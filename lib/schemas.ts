import { z } from 'zod'

// 驗證 YYYY-MM-DD 字串是否為實際存在的日期（regex 僅檢查格式，無法擋掉如 2026-02-30 的無效日期）
export function isValidCalendarDate(dateStr: string): boolean {
  const [year, month, day] = dateStr.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

// ==========================================
// 1. 貓咪基本檔案 Schema
// ==========================================
export const CatProfileSchema = z.object({
  id: z.string().uuid(),
  ownerId: z.string().uuid(), // 綁定 Supabase auth.users.id，供 RLS 權限隔離使用
  name: z.string().min(1, '請輸入貓咪名字').max(20),
  // 上限在每次驗證時才計算：寫成 .max(new Date().getFullYear() + 1) 的話，年份會在模組載入時
  // 就固定下來，長時間執行的程序跨年後仍會擋掉新一年 +1 的出生年份
  birthYear: z
    .number()
    .int()
    .min(2000, '出生年份不能早於 2000 年')
    .refine((year) => year <= new Date().getFullYear() + 1, '出生年份不能晚於明年'),
  targetWeightKg: z.number().positive('目標體重必須大於 0'),
  irisStage: z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']).default('STAGE_2'), // 使用者依獸醫診斷結果手動設定，非系統自動判定
  dailyFluidTargetMl: z.number().min(50).max(1000).default(200), // 每日飲水目標（不含輸液）
  subQFluidPrescribedMl: z.number().min(0).max(500).default(100), // 醫囑單次皮下輸液量
  subQFluidFrequencyPerDay: z.number().int().min(1).max(3).default(1), // 醫囑每日輸液次數，用於計算輸液達成度分母
  createdAt: z.string().datetime().optional()
})

// ==========================================
// 2. 每日居家照護日誌 Schema (時序與防呆)
// ==========================================
export const DailyCareLogSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  recordedAt: z.string().datetime(), // 精確打卡時間點，同一天可有多筆記錄（例如早晚各一次輸液）
  // 由 recordedAt 依裝置本地時區派生（非 UTC），避免深夜打卡時因時區換算跨日，導致 date 與使用者實際感知的日期不一致
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式必須為 YYYY-MM-DD')
    .refine(isValidCalendarDate, '請輸入實際存在的日期'),
  weightKg: z.number().min(1.0, '體重異常過低').max(15.0, '體重異常過高').optional(),
  // 此上限僅為輸入手滑防呆（例如誤打成 4000），非醫療處方上限；
  // 是否超出該貓實際醫囑量（CatProfile.subQFluidPrescribedMl）由應用層另行比對並提示，不在此硬擋。
  subQFluidMl: z.number().min(0).max(600, '單次輸液量超出安全防呆上限 (600ml)').default(0),
  waterIntakeMl: z.number().min(0).max(1000, '飲水量超出合理範圍').default(0),
  appetiteLevel: z.enum(['GREAT', 'NORMAL', 'POOR', 'FORCE_FEED']).default('NORMAL'),
  vomitCount: z.number().int().min(0).max(20).default(0),
  notes: z.string().max(100, '備註上限 100 字').optional(),
  createdAt: z.string().datetime().optional()
})

// ==========================================
// 3. 生化血檢 Schema（ADR-011：一次檢驗 + 多筆項目結果）
// 見 docs/02-data-contract/blood-test.md。
// value 一律是「標準單位」的數值，用於趨勢圖與判讀；報告使用其他單位時由使用者自行換算後填入，
// 程式不做單位換算（ADR-010、ADR-011 決策 3）。報告上的原始寫法與單位另外保存在 raw 欄位
// ==========================================
export const BLOOD_TEST_ANALYTES = [
  'BUN',
  'CREA',
  'SDMA',
  'PHOS',
  'HCT',
  'K',
  'TCA',
  'ICA',
  'ALB',
  'NA',
  'CL',
  'TCO2',
  'HCO3'
] as const
export type BloodTestAnalyte = (typeof BLOOD_TEST_ANALYTES)[number]

// max 只是防止手誤（例如多打一個 0）的上限，不是臨床判讀用的範圍。
// migration 20261130000000_add_blood_test_results.sql 的 CHECK 也有一份，調整時兩邊要一起改。
// K 之後的新增項目為暫定值，待獸醫師確認（ADR-011）
export const BLOOD_TEST_ANALYTE_SPECS: Record<
  BloodTestAnalyte,
  { label: string; shortLabel: string; unit: string; max: number }
> = {
  BUN: { label: 'BUN 尿素氮', shortLabel: 'BUN', unit: 'mg/dL', max: 300 },
  CREA: { label: 'Creatinine 肌酸酐', shortLabel: 'Creatinine', unit: 'mg/dL', max: 30 },
  SDMA: { label: 'SDMA', shortLabel: 'SDMA', unit: 'µg/dL', max: 100 },
  PHOS: { label: 'Phosphorus 血磷', shortLabel: '血磷', unit: 'mg/dL', max: 30 },
  HCT: { label: 'HCT 紅血球容積比', shortLabel: 'HCT', unit: '%', max: 70 },
  K: { label: 'K 鉀', shortLabel: 'K', unit: 'mmol/L', max: 15 },
  TCA: { label: 'Ca 總鈣', shortLabel: 'Ca', unit: 'mg/dL', max: 25 },
  ICA: { label: 'iCa 游離鈣', shortLabel: 'iCa', unit: 'mmol/L', max: 5 },
  ALB: { label: 'ALB 白蛋白', shortLabel: 'ALB', unit: 'g/dL', max: 10 },
  NA: { label: 'Na 鈉', shortLabel: 'Na', unit: 'mmol/L', max: 250 },
  CL: { label: 'Cl 氯', shortLabel: 'Cl', unit: 'mmol/L', max: 200 },
  TCO2: { label: 'TCO₂ 總二氧化碳', shortLabel: 'TCO₂', unit: 'mmol/L', max: 80 },
  HCO3: { label: 'HCO₃⁻ 碳酸氫根', shortLabel: 'HCO₃⁻', unit: 'mmol/L', max: 80 }
}

export const BLOOD_TEST_RESULT_SOURCES = ['MANUAL', 'AI_EXTRACTED'] as const
export type BloodTestResultSource = (typeof BLOOD_TEST_RESULT_SOURCES)[number]

const BloodTestResultObjectSchema = z.object({
  analyte: z.enum(BLOOD_TEST_ANALYTES),
  // 活體上不可能為 0：0 幾乎一定是「沒填」或輸入錯誤，所以下限是大於 0。上限依項目在下方檢查
  value: z.number().positive('數值必須大於 0').optional(),
  rawValueText: z.string().trim().min(1).max(30).optional(),
  rawUnit: z.string().trim().min(1).max(20).optional(),
  referenceRangeText: z.string().trim().min(1).max(40).optional(),
  referenceLow: z.number().optional(),
  referenceHigh: z.number().optional(),
  measuredAt: z.string().datetime({ offset: true }).optional(),
  instrument: z.string().trim().min(1).max(40).optional(),
  source: z.enum(BLOOD_TEST_RESULT_SOURCES).default('MANUAL')
})

export const BloodTestResultSchema = BloodTestResultObjectSchema.superRefine((result, ctx) => {
  if (result.value === undefined && result.rawValueText === undefined) {
    ctx.addIssue({ code: 'custom', path: ['value'], message: '請輸入數值' })
  }
  const { max } = BLOOD_TEST_ANALYTE_SPECS[result.analyte]
  if (result.value !== undefined && result.value > max) {
    ctx.addIssue({ code: 'custom', path: ['value'], message: '數值超出檢驗合理範圍' })
  }
  if (
    result.referenceLow !== undefined &&
    result.referenceHigh !== undefined &&
    result.referenceLow > result.referenceHigh
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['referenceLow'],
      message: '參考區間下限不能大於上限'
    })
  }
})

export type BloodTestResult = z.output<typeof BloodTestResultSchema>

const BloodTestObjectSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  testDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式必須為 YYYY-MM-DD')
    .refine(isValidCalendarDate, '請輸入實際存在的日期'),
  hospitalName: z.string().max(30).optional(),
  notes: z.string().max(100).optional(),
  // 沒有那一列就代表「未測」；寫入時至少要有一個項目（見 refineBloodTestResults）
  results: z.array(BloodTestResultSchema),
  verifiedAt: z.string().datetime().optional(),
  createdAt: z.string().datetime().optional()
})

// 寫入時的整份檢查：至少一個項目、每個項目只出現一次
export function refineBloodTestResults(
  test: { results: readonly { analyte: BloodTestAnalyte }[] },
  ctx: z.RefinementCtx
): void {
  if (test.results.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['results'], message: '請至少輸入一個檢驗項目' })
  }
  const seen = new Set<BloodTestAnalyte>()
  for (const result of test.results) {
    if (seen.has(result.analyte)) {
      ctx.addIssue({ code: 'custom', path: ['results'], message: '同一個項目只能輸入一次' })
    }
    seen.add(result.analyte)
  }
}

// 新增、編輯用：petId 與紀錄 id 由伺服器決定，不讓 client 傳入
export const BloodTestWriteSchema = BloodTestObjectSchema.omit({
  id: true,
  petId: true,
  verifiedAt: true,
  createdAt: true
}).superRefine(refineBloodTestResults)

export type BloodTestWriteInput = z.output<typeof BloodTestWriteSchema>

// 讀取資料庫既有紀錄用：不檢查「至少一個項目」，避免單筆異常資料讓整個紀錄頁打不開。
// 數值範圍與資料庫 CHECK 相同，所以讀到的資料一定通過
export const StoredBloodTestSchema = BloodTestObjectSchema

// ==========================================
// 4. 照護者協作 Schema（永久免費功能，不綁定訂閱，見 docs/05-decisions/ADR-002-subscription-tier-model.md 的 Update）
// 只記錄「被邀請的協作者」，不記錄 owner 自己——owner 的權限來自 CatProfile.ownerId，
// 詳見 docs/02-data-contract/pet-caregiver.md
// ==========================================
export const PetCaregiverSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  userId: z.string().uuid(), // 綁定 Supabase auth.users.id，被邀請的協作者帳號
  status: z.enum(['PENDING', 'ACCEPTED']).default('PENDING'),
  invitedEmail: z.string().email(),
  invitedAt: z.string().datetime().optional(),
  acceptedAt: z.string().datetime().optional()
})

// 每隻貓最多可協作的「總人數」，owner 本人已經算在這個數字裡面（不是 owner 另外 +3）。
// 例如 = 3 代表最多「owner + 2 位協作者」共 3 人，不是「owner + 3 位協作者」共 4 人。
// 累積口碑階段先固定為常數，之後如需依方案分級再改為讀取訂閱方案設定，不要一開始就過度設計
export const MAX_CAREGIVERS_PER_PET = 3

// ==========================================
// 5. 主動提醒排程 Schema（永久免費功能，不綁定訂閱，見 docs/05-decisions/ADR-002-subscription-tier-model.md 的 Update）
// ==========================================
export const ReminderScheduleSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  type: z.enum(['FLUID', 'MEDICATION', 'DAILY_LOG']),
  label: z.string().min(1, '請輸入提醒名稱').max(20),
  // 本地時間 HH:mm，MVP 只支援 Asia/Taipei 單一時區。
  // 分鐘只接受 5 的倍數（00/05/10/.../55）：cron（api/cron/send-reminders）是把現在時間
  // 無條件捨去到最近的 5 分鐘整數再比對，非 5 的倍數的時間永遠不會被匹配到，等於是個永遠
  // 不會觸發的排程，所以直接在 schema 層擋掉，不讓這種資料被建立
  timeOfDay: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5][05]$/, '時間必須是 5 分鐘的整數倍（例如 09:00、09:05）'),
  enabled: z.boolean().default(true),
  createdAt: z.string().datetime().optional()
})

// ==========================================
// 6. 瀏覽器推播訂閱 Schema（Web Push，永久免費功能）
// 純粹是「這個使用者的這個裝置」的憑證，不透過 cat_profiles/pet_caregivers 判斷任何權限
// ==========================================
export const PushSubscriptionSchema = z.object({
  id: z.string().uuid().optional(),
  userId: z.string().uuid(),
  endpoint: z.string().url(),
  p256dh: z.string().min(1),
  auth: z.string().min(1),
  createdAt: z.string().datetime().optional()
})

// ==========================================
// 7. AI 功能使用紀錄（見 docs/02-data-contract/ai-usage-log.md、ADR-010）
// 上限數字在 migration 20261127000000_add_ai_usage_logs.sql 的 claim_ai_usage 也有一份，
// Postgres 無法引用 TypeScript 常數，調整時兩邊要一起改
// ==========================================
export const AI_FEATURES = ['BLOOD_TEST_EXTRACTION', 'CARE_SUMMARY'] as const
export type AiFeature = (typeof AI_FEATURES)[number]

export const AI_USAGE_STATUSES = ['PENDING', 'SUCCEEDED', 'REFUSED', 'INVALID', 'FAILED'] as const
export type AiUsageStatus = (typeof AI_USAGE_STATUSES)[number]

// 每天上限：API 有處理（就會收費）的狀態都計入，只有 FAILED 不計
export const AI_DAILY_LIMITS: Record<AiFeature, number> = {
  BLOOD_TEST_EXTRACTION: 10,
  CARE_SUMMARY: 5
}

// 總嘗試上限：所有狀態都計入（含 FAILED），是費用的硬上限，訂為每天上限的 3 倍
export const AI_ATTEMPT_LIMITS: Record<AiFeature, number> = {
  BLOOD_TEST_EXTRACTION: 30,
  CARE_SUMMARY: 15
}

// ==========================================
// 8. 血壓紀錄 Schema（ADR-011 第 3a 步，見 docs/02-data-contract/blood-pressure.md）
// 只記收縮壓：IRIS 子分期只看收縮壓，貓最常用的都卜勒也量不準舒張壓。
// 多次量測記平均值與次數，和獸醫病歷的寫法一致（使用者決定，2026-12-02）
// ==========================================
export const BLOOD_PRESSURE_METHODS = ['DOPPLER', 'OSCILLOMETRIC', 'UNKNOWN'] as const
export type BloodPressureMethod = (typeof BLOOD_PRESSURE_METHODS)[number]

export const BLOOD_PRESSURE_SETTINGS = ['CLINIC', 'HOME'] as const
export type BloodPressureSetting = (typeof BLOOD_PRESSURE_SETTINGS)[number]

// 只擋打錯字，不是判讀門檻（暫定，待獸醫確認）；migration 的 check 也有一份，調整時兩邊要一起改
export const SYSTOLIC_MMHG_RANGE = { min: 50, max: 350 } as const

// 裝置與伺服器的時鐘可能差幾分鐘，「剛剛量的」不要被當成未來時間擋掉
const MEASURED_AT_CLOCK_TOLERANCE_MS = 10 * 60 * 1000

export const MEASURED_AT_IN_FUTURE_MESSAGE = '測量時間不能晚於現在'

// 讀取用：只檢查資料的形狀。「不能晚於現在」這類輸入規則只放在寫入用的 schema，
// 否則資料庫裡一筆異常資料（例如在 SQL Editor 打錯日期）就會讓整個紀錄頁讀取失敗
export const BloodPressureReadingSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  measuredAt: z.string().datetime(),
  systolicMmHg: z
    .number({ error: '請輸入收縮壓' })
    .int('請四捨五入到整數')
    .min(SYSTOLIC_MMHG_RANGE.min, `收縮壓最低 ${SYSTOLIC_MMHG_RANGE.min} mmHg，請確認是否打錯`)
    .max(SYSTOLIC_MMHG_RANGE.max, `收縮壓最高 ${SYSTOLIC_MMHG_RANGE.max} mmHg，請確認是否打錯`),
  readingCount: z.number().int('請輸入整數').min(1, '至少 1 次').max(20, '最多 20 次').optional(),
  method: z.enum(BLOOD_PRESSURE_METHODS).default('UNKNOWN'),
  setting: z.enum(BLOOD_PRESSURE_SETTINGS).default('CLINIC'),
  isTreating: z.boolean().default(false),
  notes: z.string().trim().max(200, '備註上限 200 字').optional(),
  createdAt: z.string().datetime().optional()
})

// 新增與編輯時由使用者提供的欄位；petId 由伺服器依登入者的貓決定
export const BloodPressureWriteSchema = BloodPressureReadingSchema.omit({
  id: true,
  petId: true,
  createdAt: true
}).extend({
  measuredAt: BloodPressureReadingSchema.shape.measuredAt.refine(
    (text) => new Date(text).getTime() <= Date.now() + MEASURED_AT_CLOCK_TOLERANCE_MS,
    MEASURED_AT_IN_FUTURE_MESSAGE
  )
})
export type BloodPressureWriteInput = z.output<typeof BloodPressureWriteSchema>

// ==========================================
// 9. 尿檢紀錄 Schema（ADR-011 第 3b 步，見 docs/02-data-contract/urine-test.md）
// 記檢驗日期與醫院（同血檢）；USG、UPC 至少一項；只存數字，報告寫「<0.1」時填 0.1 並在備註註明。
// 「有沒有泌尿道發炎或出血」用欄位記錄，第 3c 步子分期據此提醒 UPC 可能受影響（使用者決定，2026-12-02）
// ==========================================
export const URINE_SAMPLE_METHODS = ['CYSTOCENTESIS', 'FREE_CATCH', 'CATHETER', 'UNKNOWN'] as const
export type UrineSampleMethod = (typeof URINE_SAMPLE_METHODS)[number]

export const URINE_INFLAMMATION_SIGNS = ['NONE', 'PRESENT', 'UNKNOWN'] as const
export type UrineInflammationSigns = (typeof URINE_INFLAMMATION_SIGNS)[number]

// 只擋打錯字，不是判讀門檻（暫定，待獸醫確認）；migration 的 check 也有一份，調整時兩邊要一起改
export const USG_RANGE = { min: 1, max: 1.1 } as const
export const UPC_RANGE = { min: 0, max: 30 } as const

export const TEST_DATE_IN_FUTURE_MESSAGE = '檢驗日期不能晚於今天'

function hasAtMostDecimals(value: number, digits: number): boolean {
  return Number(value.toFixed(digits)) === value
}

// 欄位定義（讀取用，只檢查資料的形狀）。「不能晚於今天」這類輸入規則只放在寫入用的 schema（同血壓）。
// 匯出給表單組合自己的規則：Zod 4 不能對加了 superRefine 的 schema 再 omit／extend
export const UrineTestFieldsSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  testDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式必須為 YYYY-MM-DD')
    .refine(isValidCalendarDate, '請輸入實際存在的日期'),
  hospitalName: z.string().trim().max(30, '最多 30 個字').optional(),
  usg: z
    .number()
    .min(USG_RANGE.min, `尿比重最低 ${USG_RANGE.min.toFixed(3)}，請確認是否打錯`)
    .max(USG_RANGE.max, `尿比重最高 ${USG_RANGE.max.toFixed(3)}，請確認是否打錯`)
    .refine((value) => hasAtMostDecimals(value, 3), '最多到小數第 3 位')
    .optional(),
  upc: z
    .number()
    .min(UPC_RANGE.min, 'UPC 不能是負數')
    .max(UPC_RANGE.max, `UPC 最高 ${UPC_RANGE.max}，請確認是否打錯`)
    .refine((value) => hasAtMostDecimals(value, 2), '最多到小數第 2 位')
    .optional(),
  sampleMethod: z.enum(URINE_SAMPLE_METHODS).default('UNKNOWN'),
  inflammationSigns: z.enum(URINE_INFLAMMATION_SIGNS).default('UNKNOWN'),
  isTreating: z.boolean().default(false),
  notes: z.string().trim().max(200, '備註上限 200 字').optional(),
  createdAt: z.string().datetime().optional()
})

// 兩項都空白時，錯誤掛在 USG 欄位上，表單才知道要顯示在哪裡
export function refineHasUrineResult(
  test: { usg?: number; upc?: number },
  ctx: z.RefinementCtx
): void {
  if (test.usg === undefined && test.upc === undefined) {
    ctx.addIssue({ code: 'custom', path: ['usg'], message: '請至少填寫尿比重或 UPC 其中一項' })
  }
}

export const UrineTestSchema = UrineTestFieldsSchema.superRefine(refineHasUrineResult)

// 伺服器時區（Vercel 為 UTC）的日期可能比使用者當地晚一天，所以放寬到「UTC 的明天」，
// 涵蓋所有時區；表單另外用裝置的今天嚴格檢查
function isNotAfterTomorrowUtc(date: string): boolean {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return date <= tomorrow
}

// 新增與編輯時由使用者提供的欄位；petId 由伺服器依登入者的貓決定
export const UrineTestWriteSchema = UrineTestFieldsSchema.omit({
  id: true,
  petId: true,
  createdAt: true
})
  .extend({
    testDate: UrineTestFieldsSchema.shape.testDate.refine(
      isNotAfterTomorrowUtc,
      TEST_DATE_IN_FUTURE_MESSAGE
    )
  })
  .superRefine(refineHasUrineResult)
export type UrineTestWriteInput = z.output<typeof UrineTestWriteSchema>

// ==========================================
// 10. 醫囑與用藥 Schema（ADR-015，見 docs/02-data-contract/prescription.md）
// 只記錄、不判斷：劑量與頻率照獸醫師寫的原文存成文字，App 不解析也不檢查。
// 停用的項目填停用日期保留在清單裡，不刪除；開始與停用日期都可以是未來（預定開始、預定停藥）
// ==========================================
export const PRESCRIPTION_KINDS = ['MEDICATION', 'PRESCRIPTION_DIET', 'OTHER'] as const
export type PrescriptionKind = (typeof PRESCRIPTION_KINDS)[number]

export const PRESCRIPTION_END_BEFORE_START_MESSAGE = '停用日期不能早於開始日期'

const optionalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式必須為 YYYY-MM-DD')
  .refine(isValidCalendarDate, '請輸入實際存在的日期')
  .optional()

// 欄位上限與 migration 的 check 一致，調整時兩邊要一起改
export const PrescriptionFieldsSchema = z.object({
  id: z.string().uuid().optional(),
  petId: z.string().uuid(),
  name: z.string().trim().min(1, '請輸入名稱').max(40, '名稱最多 40 個字'),
  kind: z.enum(PRESCRIPTION_KINDS).default('MEDICATION'),
  dosage: z.string().trim().max(60, '最多 60 個字').optional(),
  startDate: optionalDateSchema,
  endDate: optionalDateSchema,
  notes: z.string().trim().max(200, '備註上限 200 字').optional(),
  createdAt: z.string().datetime().optional()
})

// 錯誤掛在停用日期欄位上，表單才知道要顯示在哪裡
export function refineEndNotBeforeStart(
  item: { startDate?: string; endDate?: string },
  ctx: z.RefinementCtx
): void {
  if (item.startDate && item.endDate && item.endDate < item.startDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['endDate'],
      message: PRESCRIPTION_END_BEFORE_START_MESSAGE
    })
  }
}

export const PrescriptionSchema = PrescriptionFieldsSchema.superRefine(refineEndNotBeforeStart)

// 新增與編輯時由使用者提供的欄位；petId 由伺服器依登入者的貓決定
export const PrescriptionWriteSchema = PrescriptionFieldsSchema.omit({
  id: true,
  petId: true,
  createdAt: true
}).superRefine(refineEndNotBeforeStart)
export type PrescriptionWriteInput = z.output<typeof PrescriptionWriteSchema>

export type CatProfile = z.infer<typeof CatProfileSchema>
export type DailyCareLog = z.infer<typeof DailyCareLogSchema>
export type BloodTest = z.output<typeof StoredBloodTestSchema>
export type PetCaregiver = z.infer<typeof PetCaregiverSchema>
export type ReminderSchedule = z.infer<typeof ReminderScheduleSchema>
export type PushSubscriptionRecord = z.infer<typeof PushSubscriptionSchema>
export type BloodPressureReading = z.output<typeof BloodPressureReadingSchema>
export type UrineTest = z.output<typeof UrineTestSchema>
export type Prescription = z.output<typeof PrescriptionSchema>
