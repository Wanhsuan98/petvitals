import type { BloodPressureSetting, UrineInflammationSigns } from '@/lib/schemas'

// IRIS 子分期（貓）的區間與摘要（ADR-011 第 3c 步）。門檻只使用 docs/99-reference/iris.md 記錄的數值。
// 這裡只回答「數值落在哪個區間」，不判定子分期：IRIS 要求依多次量測，最後由獸醫師判斷

export interface SubstageBand<T extends string> {
  substage: T
  label: string
  // 圖例與說明顯示的 IRIS 原文區間
  range: string
  // 圖上色帶的範圍 [from, to)；分類規則另外寫在 classify 函式，處理 IRIS 的邊界
  from: number
  to: number
  // 圖上色帶與說明標籤共用的顏色（綠 → 黃 → 橘 → 紅），和肌酸酐分期色帶同一組色相
  rgb: string
}

export type BloodPressureSubstage =
  'NORMOTENSIVE' | 'PREHYPERTENSIVE' | 'HYPERTENSIVE' | 'SEVERELY_HYPERTENSIVE'

export const BLOOD_PRESSURE_SUBSTAGE_BANDS: readonly SubstageBand<BloodPressureSubstage>[] = [
  {
    substage: 'NORMOTENSIVE',
    label: '血壓正常',
    range: '< 140',
    from: 0,
    to: 140,
    rgb: '85, 160, 110'
  },
  {
    substage: 'PREHYPERTENSIVE',
    label: '高血壓前期',
    range: '140–159',
    from: 140,
    to: 160,
    rgb: '235, 200, 80'
  },
  {
    substage: 'HYPERTENSIVE',
    label: '高血壓',
    range: '160–179',
    from: 160,
    to: 180,
    rgb: '230, 130, 60'
  },
  {
    substage: 'SEVERELY_HYPERTENSIVE',
    label: '嚴重高血壓',
    range: '≥ 180',
    from: 180,
    to: Number.POSITIVE_INFINITY,
    rgb: '200, 60, 50'
  }
]

export type ProteinuriaSubstage = 'NON_PROTEINURIC' | 'BORDERLINE' | 'PROTEINURIC'

export const PROTEINURIA_SUBSTAGE_BANDS: readonly SubstageBand<ProteinuriaSubstage>[] = [
  {
    substage: 'NON_PROTEINURIC',
    label: '無蛋白尿',
    range: '< 0.2',
    from: 0,
    to: 0.2,
    rgb: '85, 160, 110'
  },
  {
    substage: 'BORDERLINE',
    label: '臨界',
    range: '0.2–0.4',
    from: 0.2,
    to: 0.4,
    rgb: '235, 200, 80'
  },
  {
    substage: 'PROTEINURIC',
    label: '蛋白尿',
    range: '> 0.4',
    from: 0.4,
    to: Number.POSITIVE_INFINITY,
    rgb: '200, 60, 50'
  }
]

// 收縮壓是整數：159 屬於前期，160 屬於高血壓
export function classifySystolic(systolicMmHg: number): SubstageBand<BloodPressureSubstage> {
  const index = systolicMmHg < 140 ? 0 : systolicMmHg < 160 ? 1 : systolicMmHg < 180 ? 2 : 3
  return BLOOD_PRESSURE_SUBSTAGE_BANDS[index]
}

// 0.2 與 0.4 都屬於臨界，大於 0.4 才是蛋白尿（iris.md）
export function classifyUpc(upc: number): SubstageBand<ProteinuriaSubstage> {
  const index = upc < 0.2 ? 0 : upc <= 0.4 ? 1 : 2
  return PROTEINURIA_SUBSTAGE_BANDS[index]
}

// 兩個 YYYY-MM-DD 相差幾天（不受時區影響）
export function daysBetween(from: string, to: string): number {
  const toUtc = (date: string) => {
    const [year, month, day] = date.split('-').map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000)
}

export interface BloodPressureSubstageInput {
  // 裝置本地日期（還沒取得時用台北日期），由呼叫端換算
  date: string
  measuredAt: string
  systolicMmHg: number
  setting: BloodPressureSetting
  isTreating: boolean
}

export interface BloodPressureSubstageSummary {
  latest: {
    date: string
    systolicMmHg: number
    band: SubstageBand<BloodPressureSubstage>
    isTreating: boolean
  } | null
  clinicCount: number
  homeCount: number
  // 最近兩次醫院量測相隔幾天
  lastIntervalDays: number | null
  // IRIS：最終分類依多次量測，最好是不同天的回診。醫院量有兩個以上不同日期才算
  hasMultipleDays: boolean
}

// 血壓子分期參考只看「在醫院量」的紀錄（使用者決定，2026-12-03）：IRIS 的分類以醫院的量測流程為前提，
// 在家量的血壓仍會顯示在清單與趨勢圖上
export function summarizeBloodPressureSubstage(
  readings: readonly BloodPressureSubstageInput[]
): BloodPressureSubstageSummary {
  const clinic = readings
    .filter((reading) => reading.setting === 'CLINIC')
    .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
  const latest = clinic.at(-1)
  const previous = clinic.at(-2)
  return {
    latest: latest
      ? {
          date: latest.date,
          systolicMmHg: latest.systolicMmHg,
          band: classifySystolic(latest.systolicMmHg),
          isTreating: latest.isTreating
        }
      : null,
    clinicCount: clinic.length,
    homeCount: readings.length - clinic.length,
    lastIntervalDays: latest && previous ? daysBetween(previous.date, latest.date) : null,
    hasMultipleDays: new Set(clinic.map((reading) => reading.date)).size >= 2
  }
}

export interface ProteinuriaSubstageInput {
  testDate: string
  upc?: number
  inflammationSigns: UrineInflammationSigns
  isTreating: boolean
  createdAt?: string
}

export interface ProteinuriaSubstageSummary {
  latest: {
    date: string
    upc: number
    band: SubstageBand<ProteinuriaSubstage>
    inflammationSigns: UrineInflammationSigns
    isTreating: boolean
  } | null
  count: number
  lastIntervalDays: number | null
  // IRIS：最好依據至少兩次、間隔至少 2 週的尿液樣本
  meetsSampling: boolean
}

export const UPC_MIN_SAMPLE_INTERVAL_DAYS = 14

// 只看有驗 UPC 的尿檢（很多次尿檢只驗 USG）
export function summarizeProteinuriaSubstage(
  tests: readonly ProteinuriaSubstageInput[]
): ProteinuriaSubstageSummary {
  const withUpc = tests
    .flatMap((test) => (test.upc === undefined ? [] : [{ ...test, upc: test.upc }]))
    .sort(
      (a, b) =>
        a.testDate.localeCompare(b.testDate) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
    )
  const latest = withUpc.at(-1)
  const previous = withUpc.at(-2)
  const lastIntervalDays =
    latest && previous ? daysBetween(previous.testDate, latest.testDate) : null
  return {
    latest: latest
      ? {
          date: latest.testDate,
          upc: latest.upc,
          band: classifyUpc(latest.upc),
          inflammationSigns: latest.inflammationSigns,
          isTreating: latest.isTreating
        }
      : null,
    count: withUpc.length,
    lastIntervalDays,
    meetsSampling: lastIntervalDays !== null && lastIntervalDays >= UPC_MIN_SAMPLE_INTERVAL_DAYS
  }
}
