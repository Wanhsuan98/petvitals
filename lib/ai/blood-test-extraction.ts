import { z } from 'zod'

import {
  BLOOD_TEST_ANALYTE_SPECS,
  BLOOD_TEST_ANALYTES,
  isValidCalendarDate,
  type BloodTestAnalyte
} from '@/lib/schemas'

// 血檢報告照片的 AI 辨識結果，以及轉成表單預填值的規則。
// 規格見 docs/02-data-contract/blood-test-extraction.md。這個檔案只放純函式與 Zod schema，
// 不呼叫 API，前後端都可以引用，也方便單元測試。
// 給模型的 prompt 與 JSON schema 放在 blood-test-extraction-prompt.ts（伺服器端專用），不打包進瀏覽器

// 模型只列出報告上有的項目（results 陣列），每筆用 analyte 標明是哪一項。
// 不用「13 個項目各一個物件」：structured output 編譯出的語法會太大，API 直接回 400（2026-12-02 實測）。
// 文字欄位用空字串表示「沒有」，收到後再轉回 null（見 blood-test-extraction-prompt.ts）
const blankAsNull = z.string().transform((text) => (text.trim() === '' ? null : text.trim()))

const ExtractedResultSchema = z.object({
  value: z.number().nullable(),
  rawValueText: blankAsNull,
  unit: blankAsNull,
  sourceLabel: blankAsNull,
  referenceRange: blankAsNull,
  instrument: blankAsNull,
  measuredAt: blankAsNull
})

export type ExtractedResult = z.infer<typeof ExtractedResultSchema>

export const BloodTestExtractionSchema = z.object({
  isBloodTestReport: z.boolean(),
  testDate: blankAsNull,
  hospitalName: blankAsNull,
  results: z.array(ExtractedResultSchema.extend({ analyte: z.enum(BLOOD_TEST_ANALYTES) }))
})

export type BloodTestExtraction = z.infer<typeof BloodTestExtractionSchema>

// 每個項目接受的單位（正規化後比對：去除空白、轉小寫）。單位不同一律不預填數值，也不換算：
// 換算係數一旦用錯，數值會差到幾十倍，代價太高（ADR-010）。
// 鈉、鉀、氯、TCO₂、HCO₃⁻ 是一價離子，mEq/L 與 mmol/L 的數值相同，不需要換算，所以兩者都接受；
// 游離鈣是二價，mEq/L 是 mmol/L 的 2 倍，只接受 mmol/L
const MONOVALENT_UNITS = ['mmol/l', 'meq/l']
const ACCEPTED_UNITS: Record<BloodTestAnalyte, string[]> = {
  BUN: ['mg/dl'],
  CREA: ['mg/dl'],
  // µ（U+00B5 micro sign）與 μ（U+03BC 希臘字母 mu）在報告上都會出現
  SDMA: ['ug/dl', 'µg/dl', 'μg/dl'],
  PHOS: ['mg/dl'],
  HCT: ['%'],
  K: MONOVALENT_UNITS,
  TCA: ['mg/dl'],
  ICA: ['mmol/l'],
  ALB: ['g/dl'],
  NA: MONOVALENT_UNITS,
  CL: MONOVALENT_UNITS,
  TCO2: MONOVALENT_UNITS,
  HCO3: MONOVALENT_UNITS
}

function normalizeUnit(unit: string): string {
  return unit.replace(/\s+/g, '').toLowerCase()
}

// 數值能不能填進表單的數值欄位
export type ValuePrefill =
  | { status: 'filled'; value: number }
  | { status: 'missing' } // 報告上找不到這一項
  | { status: 'raw_only' } // 有這一項，但不是單純的數字（例如「<0.2」），只帶入原始寫法
  | { status: 'no_unit' }
  | { status: 'unit_mismatch'; unit: string; expectedUnit: string }
  | { status: 'out_of_range'; value: number }

// 報告原始資料，與表單的 ResultDetails 欄位相同；空字串代表沒有
export type DetailsPrefill = {
  rawValueText: string
  rawUnit: string
  referenceRangeText: string
  instrument: string
  measuredAt: string
}

export type AnalytePrefill = {
  value: ValuePrefill
  // 報告上找得到這一項時才有，找不到時為 undefined
  details: DetailsPrefill | undefined
  sourceLabel: string | null
}

export type BloodTestPrefill = {
  isBloodTestReport: boolean
  testDate: string | undefined
  hospitalName: string | undefined
  analytes: Record<BloodTestAnalyte, AnalytePrefill>
}

// 與 docs/02-data-contract/blood-test.md 的欄位長度上限相同，超過就截斷，不讓整次辨識失敗
const DETAIL_MAX_LENGTH = { rawValueText: 30, rawUnit: 20, referenceRangeText: 40, instrument: 40 }

function clip(text: string | null, max: number): string {
  return text ? text.slice(0, max) : ''
}

// 檢驗時間：轉成 YYYY-MM-DDTHH:mm（表單 datetime-local 的格式），日期要存在、不能晚於今天。
// 模型偶爾用空格代替 T（「2026-11-20 10:15」），一併接受
function toMeasuredAt(raw: string | null, today: string): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(raw)) return ''
  const text = raw.replace(' ', 'T')
  const date = text.slice(0, 10)
  const [hours, minutes] = text.slice(11).split(':').map(Number)
  if (!isValidCalendarDate(date) || date > today || hours > 23 || minutes > 59) return ''
  return text
}

// 原始寫法帶有 <、> 的結果（例如「<10」）不是確切的數值。prompt 已要求這時 value 回 null，
// 但模型沒照做時仍可能回傳 10，這裡再擋一次，避免畫進趨勢圖時被當成剛好 10
const QUALIFIED_RESULT_PATTERN = /^[<>≤≥＜＞]/

function toValuePrefill(analyte: BloodTestAnalyte, extracted: ExtractedResult): ValuePrefill {
  const isQualified = QUALIFIED_RESULT_PATTERN.test(extracted.rawValueText ?? '')
  if (extracted.value === null || !Number.isFinite(extracted.value) || isQualified) {
    return extracted.rawValueText ? { status: 'raw_only' } : { status: 'missing' }
  }
  if (extracted.unit === null) return { status: 'no_unit' }

  const accepted = ACCEPTED_UNITS[analyte]
  if (!accepted.includes(normalizeUnit(extracted.unit))) {
    return {
      status: 'unit_mismatch',
      unit: extracted.unit,
      expectedUnit: BLOOD_TEST_ANALYTE_SPECS[analyte].unit
    }
  }

  // 沿用資料本身的數值範圍（例如肌酸酐大於 0、最多 30），不另外定義一套
  const { max } = BLOOD_TEST_ANALYTE_SPECS[analyte]
  if (extracted.value <= 0 || extracted.value > max) {
    return { status: 'out_of_range', value: extracted.value }
  }

  return { status: 'filled', value: extracted.value }
}

function toAnalytePrefill(
  analyte: BloodTestAnalyte,
  extracted: ExtractedResult,
  today: string
): AnalytePrefill {
  const isFound = extracted.value !== null || extracted.rawValueText !== null
  return {
    value: toValuePrefill(analyte, extracted),
    // 數值不能預填（單位不同、超出範圍、或「<0.2」）時，原始資料照樣帶入：
    // 存檔後這一項只有原始寫法，不畫進趨勢圖，但報告上的內容留得下來（ADR-011 決策 3）
    details: isFound
      ? {
          // 模型沒抄原始寫法時，用它讀到的數字補上，原始資料至少有一個值
          rawValueText: clip(
            extracted.rawValueText ?? String(extracted.value),
            DETAIL_MAX_LENGTH.rawValueText
          ),
          rawUnit: clip(extracted.unit, DETAIL_MAX_LENGTH.rawUnit),
          referenceRangeText: clip(extracted.referenceRange, DETAIL_MAX_LENGTH.referenceRangeText),
          instrument: clip(extracted.instrument, DETAIL_MAX_LENGTH.instrument),
          measuredAt: toMeasuredAt(extracted.measuredAt, today)
        }
      : undefined,
    sourceLabel: extracted.sourceLabel
  }
}

function toTestDate(testDate: string | null, today: string): string | undefined {
  if (testDate === null || !/^\d{4}-\d{2}-\d{2}$/.test(testDate)) return undefined
  if (!isValidCalendarDate(testDate)) return undefined
  // YYYY-MM-DD 可以直接用字串比較先後；晚於今天的日期一定是辨識錯誤
  if (testDate > today) return undefined
  return testDate
}

function toHospitalName(hospitalName: string | null): string | undefined {
  const trimmed = hospitalName?.trim()
  if (!trimmed) return undefined
  return trimmed.slice(0, 30)
}

// 逐項列出，而不是用 Object.fromEntries：後者回傳的型別是 { [k: string]: T }，要靠型別斷言才能當成完整的
// Record。新增項目時這裡會出現型別錯誤，提醒一併處理
export function mapAnalytes<T>(
  toValue: (analyte: BloodTestAnalyte) => T
): Record<BloodTestAnalyte, T> {
  return {
    BUN: toValue('BUN'),
    CREA: toValue('CREA'),
    SDMA: toValue('SDMA'),
    PHOS: toValue('PHOS'),
    HCT: toValue('HCT'),
    K: toValue('K'),
    TCA: toValue('TCA'),
    ICA: toValue('ICA'),
    ALB: toValue('ALB'),
    NA: toValue('NA'),
    CL: toValue('CL'),
    TCO2: toValue('TCO2'),
    HCO3: toValue('HCO3')
  }
}

const MISSING: AnalytePrefill = {
  value: { status: 'missing' },
  details: undefined,
  sourceLabel: null
}

// today 為 YYYY-MM-DD，用來擋掉辨識成未來日期的 testDate、measuredAt
export function toBloodTestPrefill(
  extraction: BloodTestExtraction,
  today: string
): BloodTestPrefill {
  const isReport = extraction.isBloodTestReport
  // 同一個項目列了不只一筆時取第一筆（prompt 要求每個項目最多一筆，取日期最新的那一欄）
  const found = new Map<BloodTestAnalyte, ExtractedResult>()
  for (const { analyte, ...result } of extraction.results) {
    if (!found.has(analyte)) found.set(analyte, result)
  }
  const analytes = mapAnalytes((analyte) => {
    const result = found.get(analyte)
    return isReport && result ? toAnalytePrefill(analyte, result, today) : MISSING
  })

  return {
    isBloodTestReport: isReport,
    testDate: isReport ? toTestDate(extraction.testDate, today) : undefined,
    hospitalName: isReport ? toHospitalName(extraction.hospitalName) : undefined,
    analytes
  }
}
