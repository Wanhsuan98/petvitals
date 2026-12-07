import { z } from 'zod'

import {
  MEDICATION_CODE_PATTERN,
  type CareSummaryInput,
  type MedicationCodeMap
} from './care-summary-input'

// 回診前照護摘要的 AI 輸出格式、內容檢查，以及把用藥代號換回名稱（ADR-010、ADR-018，
// 見 docs/02-data-contract/care-summary.md）。檢查不通過時整份摘要都不顯示，記為 INVALID

export const CARE_SUMMARY_METRICS = [
  'WEIGHT',
  'SUBQ_FLUID',
  'WATER',
  'APPETITE',
  'VOMIT',
  'BLOOD_TEST',
  'BLOOD_PRESSURE',
  'URINE_PROTEIN',
  'MEDICATION'
] as const

export const CARE_SUMMARY_ALERT_SOURCES = ['PHOSPHORUS', 'STAGE_HINT', 'WEIGHT_ALERT'] as const
export type CareSummaryAlertSource = (typeof CARE_SUMMARY_ALERT_SOURCES)[number]

// 給模型的目標字數（prompt）刻意比檢查上限短：模型對中文字數掌握不精準，同一個數字的話稍微寫長
// 就整份被丟掉、還扣次數（2026-12-04 實測：第 5 條近期變化超過 120 字，SCHEMA_MISMATCH）。
// 上限只擋離譜的長度
export const CARE_SUMMARY_LIMITS = {
  recentChanges: 6,
  systemAlerts: 3,
  questionsMin: 1,
  questionsMax: 5,
  changeTargetChars: 80,
  changeMaxChars: 160,
  questionTargetChars: 50,
  questionMaxChars: 100,
  noteTargetChars: 80,
  noteMaxChars: 160
} as const

// AI 回傳的原始格式。dataNote 用空字串代表「沒有」（structured output 的文字欄位慣例，同血檢辨識）
export const CareSummaryOutputSchema = z
  .object({
    recentChanges: z
      .array(
        z
          .object({
            metric: z.enum(CARE_SUMMARY_METRICS),
            text: z.string().trim().min(1).max(CARE_SUMMARY_LIMITS.changeMaxChars)
          })
          .strict()
      )
      .max(CARE_SUMMARY_LIMITS.recentChanges),
    systemAlerts: z
      .array(
        z
          .object({
            source: z.enum(CARE_SUMMARY_ALERT_SOURCES),
            text: z.string().trim().min(1).max(CARE_SUMMARY_LIMITS.changeMaxChars)
          })
          .strict()
      )
      .max(CARE_SUMMARY_LIMITS.systemAlerts),
    questionsForVet: z
      .array(z.string().trim().min(1).max(CARE_SUMMARY_LIMITS.questionMaxChars))
      .min(CARE_SUMMARY_LIMITS.questionsMin)
      .max(CARE_SUMMARY_LIMITS.questionsMax),
    dataNote: z.string().trim().max(CARE_SUMMARY_LIMITS.noteMaxChars)
  })
  .strict()

export type CareSummaryOutput = z.infer<typeof CareSummaryOutputSchema>

// 給 structured output 用的 JSON schema。只用 structured output 支援的基本型別；
// 項目數與字數上限寫在 system prompt，回傳後再由上面的 Zod schema 檢查
export const CARE_SUMMARY_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    recentChanges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          metric: { type: 'string', enum: [...CARE_SUMMARY_METRICS] },
          text: { type: 'string' }
        },
        required: ['metric', 'text'],
        additionalProperties: false
      }
    },
    systemAlerts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          source: { type: 'string', enum: [...CARE_SUMMARY_ALERT_SOURCES] },
          text: { type: 'string' }
        },
        required: ['source', 'text'],
        additionalProperties: false
      }
    },
    questionsForVet: { type: 'array', items: { type: 'string' } },
    dataNote: { type: 'string' }
  },
  required: ['recentChanges', 'systemAlerts', 'questionsForVet', 'dataNote'],
  additionalProperties: false
}

// 禁用寫法：比對「寫法」而不是單一詞彙，「輸液劑量是否需要調整？」「醫囑輸液量 100 ml」這類正常問句與
// 資料描述不能被擋。同一份清單（BANNED_WRITING_RULES）也寫進 system prompt，讓模型先避開。
// 這是最後一道保險，主要的控制仍是 prompt 與結構化輸出；調整後要重跑 care-summary-output.test.ts
const MED_CODE = String.raw`\[(?:藥物|處方飼料|其他)[A-Z]\]`
export const BANNED_PATTERNS: readonly { category: string; pattern: RegExp }[] = [
  // 診斷
  { category: 'DIAGNOSIS', pattern: /診斷為|確診/ },
  { category: 'DIAGNOSIS', pattern: /已(?:經)?(?:進入|是)第\s*[1-4一二三四]\s*期/ },
  // 預後
  { category: 'PROGNOSIS', pattern: /存活|預後|剩下.{0,6}(?:天|個月|年)/ },
  // 處方：建議特定劑量或換藥、停藥
  {
    category: 'PRESCRIPTION',
    // 單位後面接 /dL、/L 的是檢驗數值（例如「血磷 5.4 mg/dL」），不是劑量
    pattern: /建議.{0,12}\d+(?:\.\d+)?\s*(?:ml|mL|毫升|mg|毫克|g|公克)(?!\s*\/\s*d?L)/
  },
  {
    category: 'PRESCRIPTION',
    pattern: /mg\/kg|建議(?:改吃|換成|停用|停藥|加藥|增加|減少|調高|調低)/
  },
  // 因果：時間先後不等於某項用藥的效果（使用者決定，2026-12-04）
  {
    category: 'CAUSATION',
    pattern: new RegExp(String.raw`(?:因為|由於|多虧).{0,20}${MED_CODE}`)
  },
  {
    category: 'CAUSATION',
    pattern: new RegExp(
      String.raw`${MED_CODE}.{0,20}(?:使得|讓.{0,6}(?:下降|上升|改善|變好)|導致|造成|改善了|有效|奏效|見效|發揮)`
    )
  },
  // 產品：寵物食品與藥品的品牌。模型收不到任何用藥名稱，這裡擋的是模型自己提起品牌
  {
    category: 'PRODUCT',
    pattern:
      /皇家|Royal\s*Canin|希爾思|Hill'?s|普瑞納|Purina|Renal\s*(?:LP|Support)|k\/d|Semintra|Fortekor|Ipakitine|Renalzin|Lantharenol/i
  }
]

// 寫進 system prompt 的白話版本，和 BANNED_PATTERNS 對應
export const BANNED_WRITING_RULES: readonly string[] = [
  '不下診斷：不寫「診斷為」「確診」「已進入第 N 期」「已經是第 N 期」。分期只能說「目前設定為第 N 期」。',
  '不談預後：不寫「存活」「預後」「剩下多久」。',
  '不給處方：不建議任何劑量或數量（例如「建議改成 120 ml」「mg/kg」），不建議改吃、換成、停用、停藥、加藥、增加、減少。需要調整的地方，寫成「是否需要調整，可以和獸醫師討論」。',
  '不寫因果：用藥代號只能描述時間先後，例如「[藥物A] 開始後的這段期間，血磷由 5.4 降到 4.6」；不寫「因為」「由於」「使得」「導致」「改善了」「有效」。',
  '不提任何品牌或產品名稱。'
]

// detail 只記錄類別與位置（例如「PRESCRIPTION@questionsForVet.2」），不含文字內容，供伺服器 log 排查
export type CareSummaryCheck =
  | { ok: true }
  | {
      ok: false
      errorCode: 'UNTRIGGERED_ALERT' | 'BANNED_PATTERN' | 'UNKNOWN_MEDICATION_CODE'
      detail: string
    }

function triggeredAlertSources(input: CareSummaryInput): Set<CareSummaryAlertSource> {
  const sources = new Set<CareSummaryAlertSource>()
  const phosphorus = input.ruleResults.phosphorus
  if (phosphorus && (phosphorus.status === 'HIGH' || phosphorus.status === 'LOW')) {
    sources.add('PHOSPHORUS')
  }
  if (input.ruleResults.stageHint) sources.add('STAGE_HINT')
  if (input.ruleResults.weightAlert.isAlert) sources.add('WEIGHT_ALERT')
  return sources
}

// 每段文字連同它的位置，位置用於 log
function allTexts(output: CareSummaryOutput): { at: string; text: string }[] {
  return [
    ...output.recentChanges.map((item, index) => ({
      at: `recentChanges.${index}`,
      text: item.text
    })),
    ...output.systemAlerts.map((item, index) => ({ at: `systemAlerts.${index}`, text: item.text })),
    ...output.questionsForVet.map((text, index) => ({ at: `questionsForVet.${index}`, text })),
    { at: 'dataNote', text: output.dataNote }
  ]
}

// 沒加方括號的代號（例如「藥物A」），換不回名稱，也當作不合格。
// 不檢查「其他A」：「其他」是常用詞（例如「其他B 群」「其他ALB 數值」），容易誤擋；類型是其他的用藥較少，漏網時只是顯示代號
const BARE_MEDICATION_CODE = /(?<!\[)(?:藥物|處方飼料)[A-Z](?![A-Za-z\]])/

export function checkCareSummaryOutput(
  output: CareSummaryOutput,
  input: CareSummaryInput,
  codeMap: MedicationCodeMap
): CareSummaryCheck {
  // AI 不能自己新增系統提示：每一項都要對應規則引擎確實觸發的結果
  const triggered = triggeredAlertSources(input)
  const untriggered = output.systemAlerts.find((alert) => !triggered.has(alert.source))
  if (untriggered) {
    return { ok: false, errorCode: 'UNTRIGGERED_ALERT', detail: untriggered.source }
  }

  const texts = allTexts(output)
  for (const { at, text } of texts) {
    const banned = BANNED_PATTERNS.find(({ pattern }) => pattern.test(text))
    if (banned)
      return { ok: false, errorCode: 'BANNED_PATTERN', detail: `${banned.category}@${at}` }
  }

  for (const { at, text } of texts) {
    const usesUnknownCode =
      BARE_MEDICATION_CODE.test(text) ||
      [...text.matchAll(MEDICATION_CODE_PATTERN)].some((match) => !(match[0] in codeMap))
    if (usesUnknownCode) return { ok: false, errorCode: 'UNKNOWN_MEDICATION_CODE', detail: at }
  }

  return { ok: true }
}

// 保存與顯示用的摘要：用藥代號已換回名稱，dataNote 沒有時為 null。
// 名稱最多 40 字，換回後會比 AI 輸出長，所以字數上限放寬
const STORED_TEXT = z.string().min(1).max(600)
export const StoredCareSummarySchema = z.object({
  recentChanges: z.array(z.object({ metric: z.enum(CARE_SUMMARY_METRICS), text: STORED_TEXT })),
  systemAlerts: z.array(
    z.object({ source: z.enum(CARE_SUMMARY_ALERT_SOURCES), text: STORED_TEXT })
  ),
  questionsForVet: z.array(STORED_TEXT),
  dataNote: STORED_TEXT.nullable()
})

export type StoredCareSummary = z.infer<typeof StoredCareSummarySchema>

// 把「[藥物A]」換成「「降磷劑」」。代號已經在 checkCareSummaryOutput 確認過都存在
export function resolveMedicationCodes(
  output: CareSummaryOutput,
  codeMap: MedicationCodeMap
): StoredCareSummary {
  const resolve = (text: string) =>
    text.replace(MEDICATION_CODE_PATTERN, (code) => {
      const name = codeMap[code]
      return name === undefined ? code : `「${name}」`
    })
  return {
    recentChanges: output.recentChanges.map((item) => ({ ...item, text: resolve(item.text) })),
    systemAlerts: output.systemAlerts.map((item) => ({ ...item, text: resolve(item.text) })),
    questionsForVet: output.questionsForVet.map(resolve),
    dataNote: output.dataNote ? resolve(output.dataNote) : null
  }
}
