import { differenceInCalendarDays, format, parseISO, startOfISOWeek, subDays } from 'date-fns'
import { z } from 'zod'

import { findLatestResult } from '@/lib/blood-test-results'
import {
  checkWeightLossAlert,
  compareBloodTestsChronologically,
  evaluatePhosphorusStatus,
  evaluateStageHint,
  groupDailyCareLogsByDate,
  type DailyCareSummaryPoint
} from '@/lib/clinical'
import { summarizeBloodPressureSubstage, summarizeProteinuriaSubstage } from '@/lib/iris-substage'
import { getPrescriptionStatus } from '@/lib/prescriptions'
import { getPeriodStartDate } from '@/lib/records-period'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  BLOOD_TEST_ANALYTES,
  PRESCRIPTION_KINDS,
  URINE_INFLAMMATION_SIGNS,
  type BloodPressureReading,
  type BloodTest,
  type BloodTestAnalyte,
  type CatProfile,
  type DailyCareLog,
  type Prescription,
  type PrescriptionKind,
  type UrineTest
} from '@/lib/schemas'

// 回診前照護摘要送給 AI 的輸入（ADR-010、ADR-018，規則見 docs/03-domain-logic/care-summary-input.md）。
// 趨勢數字由程式先算好，AI 只把算好的數字寫成白話。只放數值、日期與規則引擎的結果：
// 不含貓名、出生年、飼主或協作者、醫院名稱、任何備註，用藥的名稱與劑量也不送，改用代號（例如「[藥物A]」），
// 畫面顯示前再換回飼主輸入的名稱

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const NULLABLE_NUMBER = z.number().nullable()

const TrendMetricSchema = z
  .object({
    first30Avg: NULLABLE_NUMBER,
    recent30Avg: NULLABLE_NUMBER,
    changePct: NULLABLE_NUMBER
  })
  .strict()

const AppetiteCountsSchema = z
  .object({
    GREAT: z.number().int(),
    NORMAL: z.number().int(),
    POOR: z.number().int(),
    FORCE_FEED: z.number().int()
  })
  .strict()

// 用藥代號：類型名稱加一個英文字母，前後加方括號，AI 輸出時原樣使用，伺服器再換回名稱
export const MEDICATION_CODE_PATTERN = /\[(藥物|處方飼料|其他)([A-Z])\]/g

const MEDICATION_KIND_PREFIXES: Record<PrescriptionKind, string> = {
  MEDICATION: '藥物',
  PRESCRIPTION_DIET: '處方飼料',
  OTHER: '其他'
}

// .strict()：多出任何欄位（例如未來有人不小心把貓名加進來）就拋錯，不送出
export const CareSummaryInputSchema = z
  .object({
    period: z.object({ start: DATE, end: DATE, days: z.number().int() }).strict(),
    irisStage: z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']),
    careTargets: z
      .object({
        targetWeightKg: z.number(),
        dailyWaterTargetMl: z.number(),
        subQFluidPrescribedMl: z.number(),
        subQFluidFrequencyPerDay: z.number()
      })
      .strict(),
    logging: z.object({ daysWithLogs: z.number().int(), daysInPeriod: z.number().int() }).strict(),
    weight: TrendMetricSchema.nullable(),
    subQFluid: TrendMetricSchema.nullable(),
    waterIntake: TrendMetricSchema.nullable(),
    appetite: z
      .object({ recent30: AppetiteCountsSchema, previous30: AppetiteCountsSchema })
      .strict()
      .nullable(),
    vomit: z
      .object({ recent30Total: z.number().int(), previous30Total: z.number().int() })
      .strict()
      .nullable(),
    weeklySeries: z.array(
      z
        .object({
          weekStart: DATE,
          weightKg: NULLABLE_NUMBER,
          avgSubQFluidMl: NULLABLE_NUMBER,
          avgWaterMl: NULLABLE_NUMBER
        })
        .strict()
    ),
    // 期間內的血檢，只有日期與標準單位的數值；不含醫院、儀器、參考區間、報告原文
    bloodTests: z.array(
      z
        .object({
          testDate: DATE,
          results: z.array(
            z.object({ analyte: z.enum(BLOOD_TEST_ANALYTES), value: z.number() }).strict()
          )
        })
        .strict()
    ),
    // 項目代碼 → 名稱與單位，讓摘要寫「肌酸酐」而不是「CREA」
    analytes: z.record(z.string(), z.object({ name: z.string(), unit: z.string() }).strict()),
    bloodPressure: z
      .object({
        clinicReadings: z.array(
          z.object({ date: DATE, systolicMmHg: z.number(), isTreating: z.boolean() }).strict()
        ),
        homeReadingCount: z.number().int()
      })
      .strict()
      .nullable(),
    urineProtein: z
      .array(
        z
          .object({
            testDate: DATE,
            upc: z.number(),
            inflammationSigns: z.enum(URINE_INFLAMMATION_SIGNS)
          })
          .strict()
      )
      .nullable(),
    medications: z.array(
      z
        .object({
          code: z.string().regex(/^\[(藥物|處方飼料|其他)[A-Z]\]$/),
          kind: z.enum(PRESCRIPTION_KINDS),
          startDate: DATE.nullable(),
          endDate: DATE.nullable()
        })
        .strict()
    ),
    ruleResults: z
      .object({
        phosphorus: z
          .object({
            status: z.enum(['LOW', 'IN_TARGET', 'HIGH', 'INVALID']),
            latestValue: z.number(),
            testDate: DATE,
            targetMin: z.number(),
            targetMax: z.number()
          })
          .strict()
          .nullable(),
        stageHint: z.object({ suggestedStage: z.string() }).strict().nullable(),
        weightAlert: z.object({ isAlert: z.boolean(), dropRate: z.number() }).strict(),
        bloodPressureSubstage: z
          .object({
            latestBand: z.string(),
            latestSystolicMmHg: z.number(),
            latestDate: DATE,
            clinicCount: z.number().int(),
            hasMultipleDays: z.boolean()
          })
          .strict()
          .nullable(),
        proteinuriaSubstage: z
          .object({
            latestBand: z.string(),
            latestUpc: z.number(),
            latestDate: DATE,
            count: z.number().int(),
            meetsSampling: z.boolean()
          })
          .strict()
          .nullable()
      })
      .strict()
  })
  .strict()

export type CareSummaryInput = z.infer<typeof CareSummaryInputSchema>
type TrendMetric = z.infer<typeof TrendMetricSchema>
type AppetiteCounts = z.infer<typeof AppetiteCountsSchema>

// 代號 → 飼主輸入的名稱。只留在伺服器，用來把 AI 輸出的代號換回名稱，不送給 AI
export type MedicationCodeMap = Record<string, string>

export interface CareSummaryInputSource {
  catProfile: CatProfile
  dailyCareLogs: readonly DailyCareLog[]
  bloodTests: readonly BloodTest[]
  // date 由呼叫端依量測時間換算成日期（伺服器上用台北日期）
  bloodPressureReadings: readonly (BloodPressureReading & { date: string })[]
  urineTests: readonly UrineTest[]
  prescriptions: readonly Prescription[]
  // YYYY-MM-DD，由呼叫端傳入，不在函式內讀系統時間
  today: string
}

const TREND_WINDOW_DAYS = 30
// 有資料起點到今天不足這個天數時，前 30 天與最近 30 天會重疊，不比較
const MIN_DAYS_FOR_COMPARISON = 60

function shiftDays(date: string, days: number): string {
  return format(subDays(parseISO(date), days), 'yyyy-MM-dd')
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function average(values: readonly number[], digits: number): number | null {
  if (values.length === 0) return null
  return round(values.reduce((sum, value) => sum + value, 0) / values.length, digits)
}

function inRange(date: string, start: string, end: string): boolean {
  return date >= start && date <= end
}

// 每個指標各自依自己的資料決定「有資料起點」（期間開始日與第一筆有值的日子取較晚者）
export function buildTrendMetric(
  points: readonly { date: string; value: number }[],
  periodStart: string,
  today: string,
  digits: number
): TrendMetric | null {
  if (points.length === 0) return null
  const dataStart = points[0].date > periodStart ? points[0].date : periodStart
  const recentStart = shiftDays(today, TREND_WINDOW_DAYS - 1)
  const recent30Avg = average(
    points.filter((point) => inRange(point.date, recentStart, today)).map((point) => point.value),
    digits
  )
  const hasEnoughSpan =
    differenceInCalendarDays(parseISO(today), parseISO(dataStart)) + 1 >= MIN_DAYS_FOR_COMPARISON
  if (!hasEnoughSpan) return { first30Avg: null, recent30Avg, changePct: null }

  const firstEnd = shiftDays(dataStart, -(TREND_WINDOW_DAYS - 1))
  const first30Avg = average(
    points.filter((point) => inRange(point.date, dataStart, firstEnd)).map((point) => point.value),
    digits
  )
  const changePct =
    first30Avg !== null && recent30Avg !== null && first30Avg !== 0
      ? round(((recent30Avg - first30Avg) / first30Avg) * 100, 1)
      : null
  return { first30Avg, recent30Avg, changePct }
}

function emptyAppetiteCounts(): AppetiteCounts {
  return { GREAT: 0, NORMAL: 0, POOR: 0, FORCE_FEED: 0 }
}

function buildWeeklySeries(
  points: readonly DailyCareSummaryPoint[]
): CareSummaryInput['weeklySeries'] {
  const byWeek = new Map<string, { weightKg: number | null; fluid: number[]; water: number[] }>()
  for (const point of points) {
    const weekStart = format(startOfISOWeek(parseISO(point.date)), 'yyyy-MM-dd')
    const week = byWeek.get(weekStart) ?? { weightKg: null, fluid: [], water: [] }
    if (typeof point.weightKg === 'number') week.weightKg = point.weightKg
    week.fluid.push(point.totalFluidMl)
    week.water.push(point.totalWaterMl)
    byWeek.set(weekStart, week)
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, week]) => ({
      weekStart,
      weightKg: week.weightKg,
      avgSubQFluidMl: average(week.fluid, 0),
      avgWaterMl: average(week.water, 0)
    }))
}

// 期間內還在使用、或期間內停用的項目；尚未開始的不送（還沒有可以對照的資料）。
// 代號依類型分組，各自依開始日期排序後給 A、B、C…，沒有開始日期的排最前面
function buildMedications(
  prescriptions: readonly Prescription[],
  periodStart: string,
  today: string
): { medications: CareSummaryInput['medications']; codeMap: MedicationCodeMap } {
  const relevant = prescriptions
    .filter((item) => item.endDate === undefined || item.endDate >= periodStart)
    .filter((item) => getPrescriptionStatus(item, today) !== 'UPCOMING')
    .sort(
      (a, b) =>
        (a.startDate ?? '').localeCompare(b.startDate ?? '') ||
        (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
    )
  const nextIndex: Record<PrescriptionKind, number> = {
    MEDICATION: 0,
    PRESCRIPTION_DIET: 0,
    OTHER: 0
  }
  const medications: CareSummaryInput['medications'] = []
  const codeMap: MedicationCodeMap = {}
  for (const item of relevant) {
    const index = nextIndex[item.kind]
    // 同一類超過 26 項時不再送出（實務上不會發生），避免代號重複
    if (index >= 26) continue
    nextIndex[item.kind] = index + 1
    const code = `[${MEDICATION_KIND_PREFIXES[item.kind]}${String.fromCharCode(65 + index)}]`
    codeMap[code] = item.name
    medications.push({
      code,
      kind: item.kind,
      startDate: item.startDate ?? null,
      endDate: item.endDate ?? null
    })
  }
  return { medications, codeMap }
}

export function buildCareSummaryInput(source: CareSummaryInputSource): {
  input: CareSummaryInput
  codeMap: MedicationCodeMap
} {
  const { catProfile, today } = source
  const periodStart = getPeriodStartDate('6m', today) ?? today
  const periodDays = differenceInCalendarDays(parseISO(today), parseISO(periodStart)) + 1

  const points = groupDailyCareLogsByDate([...source.dailyCareLogs]).filter((point) =>
    inRange(point.date, periodStart, today)
  )
  const weightPoints = points.flatMap((point) =>
    typeof point.weightKg === 'number' ? [{ date: point.date, value: point.weightKg }] : []
  )

  // 食慾與嘔吐依筆數計算，最近 30 天對照前一段 30 天
  const recentStart = shiftDays(today, TREND_WINDOW_DAYS - 1)
  const previousStart = shiftDays(today, TREND_WINDOW_DAYS * 2 - 1)
  const previousEnd = shiftDays(today, TREND_WINDOW_DAYS)
  const recentLogs = source.dailyCareLogs.filter((log) => inRange(log.date, recentStart, today))
  const previousLogs = source.dailyCareLogs.filter((log) =>
    inRange(log.date, previousStart, previousEnd)
  )
  const hasAppetiteWindowLogs = recentLogs.length > 0 || previousLogs.length > 0
  const countAppetite = (logs: readonly DailyCareLog[]) =>
    logs.reduce((counts, log) => {
      counts[log.appetiteLevel] += 1
      return counts
    }, emptyAppetiteCounts())
  const sumVomit = (logs: readonly DailyCareLog[]) =>
    logs.reduce((sum, log) => sum + log.vomitCount, 0)

  const sortedTests = [...source.bloodTests].sort(compareBloodTestsChronologically)
  const periodTests = sortedTests.filter((test) => inRange(test.testDate, periodStart, today))
  const bloodTests = periodTests.map((test) => ({
    testDate: test.testDate,
    results: test.results.flatMap((result) =>
      result.value === undefined ? [] : [{ analyte: result.analyte, value: result.value }]
    )
  }))
  const analytesInPeriod = new Set<BloodTestAnalyte>(
    bloodTests.flatMap((test) => test.results.map((result) => result.analyte))
  )
  const analytes = Object.fromEntries(
    BLOOD_TEST_ANALYTES.filter((analyte) => analytesInPeriod.has(analyte)).map((analyte) => [
      analyte,
      {
        name: BLOOD_TEST_ANALYTE_SPECS[analyte].label,
        unit: BLOOD_TEST_ANALYTE_SPECS[analyte].unit
      }
    ])
  )

  const periodReadings = source.bloodPressureReadings.filter((reading) =>
    inRange(reading.date, periodStart, today)
  )
  const clinicReadings = periodReadings
    .filter((reading) => reading.setting === 'CLINIC')
    .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
    .map((reading) => ({
      date: reading.date,
      systolicMmHg: reading.systolicMmHg,
      isTreating: reading.isTreating
    }))

  const urineProtein = source.urineTests
    .filter((test) => test.upc !== undefined && inRange(test.testDate, periodStart, today))
    .sort((a, b) => a.testDate.localeCompare(b.testDate))
    .map((test) => ({
      testDate: test.testDate,
      upc: test.upc ?? 0,
      inflammationSigns: test.inflammationSigns
    }))

  // 規則引擎的結果：血磷、分期提示看全部資料的最新一筆（不限期間），和紀錄頁、回診報告一致
  const latestPhosphorus = findLatestResult(sortedTests, 'PHOS')
  const phosphorusStatus =
    latestPhosphorus && evaluatePhosphorusStatus(catProfile.irisStage, latestPhosphorus.value)
  const stageHint = evaluateStageHint(catProfile.irisStage, {
    creatinine: findLatestResult(sortedTests, 'CREA')?.value,
    sdma: findLatestResult(sortedTests, 'SDMA')?.value
  })
  const bloodPressureSubstage = summarizeBloodPressureSubstage(source.bloodPressureReadings)
  const proteinuriaSubstage = summarizeProteinuriaSubstage(source.urineTests)

  const { medications, codeMap } = buildMedications(source.prescriptions, periodStart, today)

  const input: CareSummaryInput = {
    period: { start: periodStart, end: today, days: periodDays },
    irisStage: catProfile.irisStage,
    careTargets: {
      targetWeightKg: catProfile.targetWeightKg,
      dailyWaterTargetMl: catProfile.dailyFluidTargetMl,
      subQFluidPrescribedMl: catProfile.subQFluidPrescribedMl,
      subQFluidFrequencyPerDay: catProfile.subQFluidFrequencyPerDay
    },
    logging: { daysWithLogs: points.length, daysInPeriod: periodDays },
    weight: buildTrendMetric(weightPoints, periodStart, today, 2),
    // 有打卡的日子才算，沒有紀錄的日子不算成 0（同 daily-aggregation.md）
    subQFluid: buildTrendMetric(
      points.map((point) => ({ date: point.date, value: point.totalFluidMl })),
      periodStart,
      today,
      0
    ),
    waterIntake: buildTrendMetric(
      points.map((point) => ({ date: point.date, value: point.totalWaterMl })),
      periodStart,
      today,
      0
    ),
    appetite: hasAppetiteWindowLogs
      ? { recent30: countAppetite(recentLogs), previous30: countAppetite(previousLogs) }
      : null,
    vomit: hasAppetiteWindowLogs
      ? { recent30Total: sumVomit(recentLogs), previous30Total: sumVomit(previousLogs) }
      : null,
    weeklySeries: buildWeeklySeries(points),
    bloodTests,
    analytes,
    bloodPressure:
      periodReadings.length > 0
        ? { clinicReadings, homeReadingCount: periodReadings.length - clinicReadings.length }
        : null,
    urineProtein: urineProtein.length > 0 ? urineProtein : null,
    medications,
    ruleResults: {
      phosphorus:
        latestPhosphorus && phosphorusStatus
          ? {
              status: phosphorusStatus.status,
              latestValue: latestPhosphorus.value,
              testDate: latestPhosphorus.test.testDate,
              targetMin: phosphorusStatus.target.min,
              targetMax: phosphorusStatus.target.max
            }
          : null,
      stageHint: stageHint.shouldSuggestReview
        ? { suggestedStage: stageHint.suggestedStage }
        : null,
      weightAlert: checkWeightLossAlert([...source.dailyCareLogs], today),
      bloodPressureSubstage: bloodPressureSubstage.latest
        ? {
            latestBand: bloodPressureSubstage.latest.band.label,
            latestSystolicMmHg: bloodPressureSubstage.latest.systolicMmHg,
            latestDate: bloodPressureSubstage.latest.date,
            clinicCount: bloodPressureSubstage.clinicCount,
            hasMultipleDays: bloodPressureSubstage.hasMultipleDays
          }
        : null,
      proteinuriaSubstage: proteinuriaSubstage.latest
        ? {
            latestBand: proteinuriaSubstage.latest.band.label,
            latestUpc: proteinuriaSubstage.latest.upc,
            latestDate: proteinuriaSubstage.latest.date,
            count: proteinuriaSubstage.count,
            meetsSampling: proteinuriaSubstage.meetsSampling
          }
        : null
    }
  }

  // 去識別化的最後一道檢查：多出任何欄位就拋錯，不送出
  return { input: CareSummaryInputSchema.parse(input), codeMap }
}

// 期間內有紀錄的天數少於 7 天、而且沒有任何血檢時，不呼叫 AI（不計入使用次數）
export const MIN_DAYS_WITH_LOGS = 7

export function hasEnoughDataForSummary(input: CareSummaryInput): boolean {
  return input.logging.daysWithLogs >= MIN_DAYS_WITH_LOGS || input.bloodTests.length > 0
}
