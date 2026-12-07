'use client'

import { ChevronDown } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useMemo, useState, type ReactNode } from 'react'

import { CareSummaryPanel, CareSummaryPrintContent } from '@/components/care-summary-panel'
import { Button } from '@/components/ui/button'
import type { CareSummaryViewData } from '@/lib/data/care-summary-view'
import {
  checkWeightLossAlert,
  compareBloodTestsChronologically,
  evaluatePhosphorusStatus,
  isPhosphorusOutOfTarget,
  PHOSPHORUS_STATUS_LABELS,
  groupDailyCareLogsByDate
} from '@/lib/clinical'
import { findLatestResult, formatResultValue, getResultValue } from '@/lib/blood-test-results'
import {
  BLOOD_TEST_ANALYTES,
  BLOOD_TEST_ANALYTE_SPECS,
  type BloodTest,
  type BloodTestAnalyte,
  type CatProfile,
  type DailyCareLog
} from '@/lib/schemas'
import { summarizeBloodPressureSubstage, summarizeProteinuriaSubstage } from '@/lib/iris-substage'
import { getPeriodStartDate, isOnOrAfter } from '@/lib/records-period'
import {
  REPORT_PERIOD_LABELS,
  REPORT_PERIODS,
  selectReportTableRows,
  type ReportPeriod
} from '@/lib/report-period'
import {
  formatPrescriptionPeriod,
  groupPrescriptions,
  PRESCRIPTION_KIND_LABELS
} from '@/lib/prescriptions'
import type { BloodPressureReading, Prescription, UrineTest } from '@/lib/schemas'
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString } from '@/lib/utils'
import { buildVisitHighlights, formatMonthDay } from '@/lib/visit-highlights'
import { formatStageNumber } from '@/app/(dashboard)/records/blood-test-summary'
import { localDateOf } from '@/app/(dashboard)/records/records-period'
import { SubstagePill } from '@/app/(dashboard)/records/substage-panels'
import {
  KidneyMarkersChart,
  KidneyMarkersLegend,
  PhosphorusChart,
  PhosphorusLimitLegend
} from '@/app/(dashboard)/records/trend-charts'

import { VisitHighlightsCard } from './visit-highlights-card'

const RECENT_CARE_WINDOW_DAYS = 14
const VET_DATA_ID = 'vet-data'

const IRIS_STAGE_LABELS: Record<CatProfile['irisStage'], string> = {
  STAGE_1: 'IRIS 第 1 期',
  STAGE_2: 'IRIS 第 2 期',
  STAGE_3: 'IRIS 第 3 期',
  STAGE_4: 'IRIS 第 4 期'
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

function formatSubstageCount(count: number, lastIntervalDays: number | null): string {
  return lastIntervalDays === null
    ? `共 ${count} 次`
    : `共 ${count} 次・最近兩次相隔 ${lastIntervalDays} 天`
}

function EmptyChartNote({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

function SummaryCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1 rounded-lg border p-3 print:p-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

// 表格固定的欄位。其他項目（鉀、鈉等，ADR-011）只列出有驗的，放在最後一欄，
// 13 欄全部攤開在 A4 上放不下
const REPORT_TABLE_ANALYTES: readonly BloodTestAnalyte[] = ['BUN', 'CREA', 'SDMA', 'PHOS', 'HCT']

// 表頭沿用報告原本的寫法：腎指標用英文縮寫（和檢驗報告一致），血磷用中文
const REPORT_COLUMN_LABELS: Partial<Record<BloodTestAnalyte, string>> = {
  BUN: 'BUN',
  CREA: 'Creatinine',
  SDMA: 'SDMA',
  PHOS: '血磷',
  HCT: 'HCT'
}

function formatOtherResults(test: BloodTest): string {
  const others = BLOOD_TEST_ANALYTES.filter(
    (analyte) =>
      !REPORT_TABLE_ANALYTES.includes(analyte) &&
      test.results.some((result) => result.analyte === analyte)
  )
  if (others.length === 0) return '—'
  return others
    .map(
      (analyte) =>
        `${BLOOD_TEST_ANALYTE_SPECS[analyte].shortLabel} ${formatResultValue(test, analyte)}`
    )
    .join('・')
}

export function ReportView({
  catProfile,
  dailyCareLogs,
  bloodTests,
  bloodPressureReadings,
  urineTests,
  prescriptions,
  careSummary,
  serverToday,
  initialPeriod
}: {
  catProfile: CatProfile
  dailyCareLogs: DailyCareLog[]
  bloodTests: BloodTest[]
  bloodPressureReadings: BloodPressureReading[]
  urineTests: UrineTest[]
  // null：用藥清單讀取失敗
  prescriptions: Prescription[] | null
  careSummary: CareSummaryViewData
  // 伺服器端的台北日期：取得裝置本地日期前，用來計算資料範圍，避免先畫出全部再縮回去
  serverToday: string
  initialPeriod: ReportPeriod
}) {
  const router = useRouter()
  const sortedBloodTests = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically),
    [bloodTests]
  )

  // 本地日期只在瀏覽器取得（SSR 時為空字串），避免伺服器的 UTC 時鐘算出差一天的窗口與產出日期
  const localTime = useLocalTime()
  const isLocalReady = localTime !== null
  const todayDate = isLocalReady ? toLocalDateString(new Date(localTime)) : ''

  // 資料範圍只影響血檢趨勢圖與表格；最新數值、近 14 天摘要與子分期參考不受影響（ADR-014）。
  // 狀態放在網址 ?range=，只改網址、不重新向伺服器取資料
  const [period, setPeriod] = useState<ReportPeriod>(initialPeriod)
  function changePeriod(nextPeriod: ReportPeriod) {
    setPeriod(nextPeriod)
    window.history.replaceState(null, '', `?range=${nextPeriod}`)
  }
  const rangeEndDate = todayDate || serverToday
  const periodStart = getPeriodStartDate(period, rangeEndDate)
  const periodBloodTests = sortedBloodTests.filter((test) =>
    isOnOrAfter(test.testDate, periodStart)
  )
  const { rows: tableTests, omittedCount } = selectReportTableRows(periodBloodTests, period)
  const rangeStartDate = periodStart ?? sortedBloodTests[0]?.testDate
  // 可以只存部分結果（ADR-011）：範圍內的血檢可能都沒驗某些項目，這時不畫只有色帶的空圖
  const hasPeriodKidneyMarkers = periodBloodTests.some(
    (test) =>
      getResultValue(test, 'CREA') !== undefined || getResultValue(test, 'SDMA') !== undefined
  )
  const hasPeriodPhosphorus = periodBloodTests.some(
    (test) => getResultValue(test, 'PHOS') !== undefined
  )

  const bloodPressureSubstage = summarizeBloodPressureSubstage(
    bloodPressureReadings.map((reading) => ({
      ...reading,
      date: localDateOf(reading.measuredAt, isLocalReady)
    }))
  )
  const proteinuriaSubstage = summarizeProteinuriaSubstage(urineTests)
  // 報告只列使用中的項目（ADR-015）；尚未開始與已停用的看設定頁的清單
  const activePrescriptions =
    prescriptions === null ? null : groupPrescriptions(prescriptions, rangeEndDate).active

  const weightAlert = useMemo(
    () => checkWeightLossAlert(dailyCareLogs, todayDate),
    [dailyCareLogs, todayDate]
  )

  const recentSummary = useMemo(() => {
    // 還沒取得本地日期（SSR 與 hydration 首次渲染）時不算摘要，畫面顯示「載入中」而不是一排 0
    if (!todayDate) return null
    const cutoffDate = new Date(`${todayDate}T00:00:00`)
    // 含今天共 RECENT_CARE_WINDOW_DAYS 個日曆日，跟體重警報的窗口算法一致
    cutoffDate.setDate(cutoffDate.getDate() - (RECENT_CARE_WINDOW_DAYS - 1))
    const cutoff = toLocalDateString(cutoffDate)

    const points = groupDailyCareLogsByDate(dailyCareLogs).filter((point) => point.date >= cutoff)
    const latestWeightPoint = [...points]
      .reverse()
      .find((point) => typeof point.weightKg === 'number')

    return {
      daysRecorded: points.length,
      avgFluidMl: average(points.map((point) => point.totalFluidMl)),
      avgWaterMl: average(points.map((point) => point.totalWaterMl)),
      latestWeightKg: latestWeightPoint?.weightKg
    }
  }, [dailyCareLogs, todayDate])

  // 取血磷最新的一筆，不是最新一次檢驗：最近一次回診可能沒有驗血磷（ADR-011 決策 5）
  const latestPhosphorus = findLatestResult(bloodTests, 'PHOS')
  const latestPhosphorusStatus = latestPhosphorus
    ? evaluatePhosphorusStatus(catProfile.irisStage, latestPhosphorus.value)
    : null

  const highlights = buildVisitHighlights({
    irisStage: catProfile.irisStage,
    bloodTests,
    bloodPressure: bloodPressureSubstage,
    proteinuria: proteinuriaSubstage,
    dailyCareLogs,
    weightAlert,
    today: todayDate
  })

  // AI 整理：螢幕上的卡片在上半部、列印內容在最後一頁，兩邊讀同一份（ADR-019）
  const [savedSummary, setSavedSummary] = useState(careSummary.saved)
  const [isAiIncludedInPrint, setIsAiIncludedInPrint] = useState(false)
  // 手機上「給獸醫的資料」預設收合；平板以上與列印一律展開（ADR-019）
  const [isVetDataOpen, setIsVetDataOpen] = useState(false)

  // 血檢趨勢表與手機卡片共用：血磷超出目前分期的控制目標時以紅字標示
  function isPhosphorusFlagged(test: BloodTest): boolean {
    const phosphorus = getResultValue(test, 'PHOS')
    return (
      phosphorus !== undefined &&
      isPhosphorusOutOfTarget(evaluatePhosphorusStatus(catProfile.irisStage, phosphorus).status)
    )
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {/* PWA 以 standalone 開啟時沒有瀏覽器返回鍵，報告頁又不在底部 Tab 版面內。
            從首頁或紀錄頁進來都回到原本的頁面；直接開網址（沒有上一頁）才回紀錄頁 */}
        <button
          type="button"
          onClick={() => {
            if (window.history.length > 1) router.back()
            else router.push('/records')
          }}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          ← 返回
        </button>
        <h1 className="text-base font-semibold sm:text-lg">回診摘要報告</h1>
        <Button onClick={() => window.print()}>列印 / 匯出 PDF</Button>
      </div>

      {/* 上半部「這次回診的重點」給飼主看，不列印（ADR-019） */}
      <section aria-labelledby="visit-focus-heading" className="space-y-3 print:hidden">
        <div>
          <h2 id="visit-focus-heading" className="text-lg font-semibold">
            {catProfile.name} 這次回診的重點
          </h2>
          <p className="text-xs text-muted-foreground">
            {todayDate ? `${formatMonthDay(todayDate)}・` : ''}目前設定為
            {IRIS_STAGE_LABELS[catProfile.irisStage]}
          </p>
        </div>
        <VisitHighlightsCard highlights={highlights} />
        <CareSummaryPanel
          saved={savedSummary}
          onSaved={setSavedSummary}
          initialRemaining={careSummary.remaining}
          isStale={careSummary.isStale}
          isIncludedInPrint={isAiIncludedInPrint}
          onIncludedInPrintChange={setIsAiIncludedInPrint}
        />
      </section>

      {/* 下半部「給獸醫的資料」就是列印的內容 */}
      <div className="space-y-2 border-t border-dashed pt-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">給獸醫的資料</h2>
            <p className="text-xs text-muted-foreground">按「列印」印出的就是這部分</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="sm:hidden"
            aria-expanded={isVetDataOpen}
            aria-controls={VET_DATA_ID}
            onClick={() => setIsVetDataOpen((isOpen) => !isOpen)}
          >
            {isVetDataOpen ? '收合' : '展開完整資料'}
            <ChevronDown
              className={isVetDataOpen ? 'size-4 rotate-180' : 'size-4'}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {/* 收合只影響手機螢幕；列印時一律印出 */}
      <div
        id={VET_DATA_ID}
        className={
          isVetDataOpen
            ? 'space-y-4 print:space-y-2'
            : 'hidden space-y-4 sm:block print:block print:space-y-2'
        }
      >
        {/* 選擇按鈕不印出來，報告上印的是「血檢資料範圍」 */}
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <span className="text-sm text-muted-foreground">血檢資料範圍</span>
          <div role="group" aria-label="血檢資料範圍" className="flex flex-wrap gap-2">
            {REPORT_PERIODS.map((option) => (
              <Button
                key={option}
                size="sm"
                variant={option === period ? 'default' : 'outline'}
                aria-pressed={option === period}
                onClick={() => changePeriod(option)}
              >
                {REPORT_PERIOD_LABELS[option]}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-lg border p-4 sm:p-6 print:space-y-2 print:rounded-none print:border-none print:p-0">
          <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b pb-3 print:pb-2">
            <div>
              <h2 className="text-xl font-semibold">{catProfile.name} — 回診摘要報告</h2>
              <p className="text-sm text-muted-foreground">
                {IRIS_STAGE_LABELS[catProfile.irisStage]}・目標體重 {catProfile.targetWeightKg}
                kg
              </p>
            </div>
            <div className="text-xs text-muted-foreground sm:text-right">
              <p>產出日期：{todayDate || '—'}</p>
              {rangeStartDate && (
                <p>
                  血檢資料範圍：{rangeStartDate} ～ {rangeEndDate}（{REPORT_PERIOD_LABELS[period]}）
                </p>
              )}
            </div>
          </header>

          {weightAlert.isAlert && (
            <div
              role="alert"
              className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm font-medium text-destructive print:bg-transparent"
            >
              體重在近期窗口內下滑了 {weightAlert.dropRate}%，建議優先與獸醫師討論。
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:grid-cols-5">
            <SummaryCard title="最新體重">
              <p className="text-lg font-semibold print:text-base">
                {recentSummary === null
                  ? '載入中…'
                  : typeof recentSummary.latestWeightKg === 'number'
                    ? `${recentSummary.latestWeightKg} kg`
                    : '尚無紀錄'}
              </p>
            </SummaryCard>

            <SummaryCard
              title={
                recentSummary === null
                  ? `近 ${RECENT_CARE_WINDOW_DAYS} 天平均每日照護量`
                  : `近 ${RECENT_CARE_WINDOW_DAYS} 天平均每日照護量（依 ${recentSummary.daysRecorded}/${RECENT_CARE_WINDOW_DAYS} 天記錄計算）`
              }
            >
              <p className="text-sm">
                {recentSummary === null
                  ? '載入中…'
                  : `輸液 ${recentSummary.avgFluidMl} ml・飲水 ${recentSummary.avgWaterMl} ml`}
              </p>
              <p className="text-xs text-muted-foreground">
                醫囑單次輸液 {catProfile.subQFluidPrescribedMl} ml，每日
                {catProfile.subQFluidFrequencyPerDay} 次・飲水目標 {catProfile.dailyFluidTargetMl}{' '}
                ml
              </p>
            </SummaryCard>

            <SummaryCard title="最新血磷狀態">
              {latestPhosphorus && latestPhosphorusStatus ? (
                <>
                  <p className="text-lg font-semibold print:text-base">
                    {latestPhosphorus.value} mg/dL
                  </p>
                  <p
                    className={
                      isPhosphorusOutOfTarget(latestPhosphorusStatus.status)
                        ? 'text-xs text-destructive'
                        : 'text-xs text-muted-foreground'
                    }
                  >
                    {PHOSPHORUS_STATUS_LABELS[latestPhosphorusStatus.status]}（
                    {latestPhosphorus.test.testDate}）
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {`腎病控制目標 ${latestPhosphorusStatus.target.min}–${latestPhosphorusStatus.target.max} mg/dL（IRIS 2026，依目前分期；非檢驗室參考區間）`}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {sortedBloodTests.length > 0 ? '尚無血磷紀錄' : '尚無血檢紀錄'}
                </p>
              )}
            </SummaryCard>

            {/* 子分期參考只看醫院量的血壓、有驗 UPC 的尿檢，不受資料範圍影響（ADR-011 第 3c 步） */}
            <SummaryCard title="血壓（醫院量，收縮壓）">
              {bloodPressureSubstage.latest ? (
                <>
                  <p className="text-lg font-semibold print:text-base">
                    {bloodPressureSubstage.latest.systolicMmHg} mmHg
                  </p>
                  <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                    <SubstagePill band={bloodPressureSubstage.latest.band} />（
                    {bloodPressureSubstage.latest.date}）
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatSubstageCount(
                      bloodPressureSubstage.clinicCount,
                      bloodPressureSubstage.lastIntervalDays
                    )}
                    {bloodPressureSubstage.latest.isTreating ? '・治療中' : ''}
                    {bloodPressureSubstage.homeCount > 0
                      ? `・另有在家量 ${bloodPressureSubstage.homeCount} 次未列入`
                      : ''}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {bloodPressureSubstage.homeCount > 0 ? '尚無醫院量的紀錄' : '尚無血壓紀錄'}
                </p>
              )}
            </SummaryCard>

            <SummaryCard title="尿蛋白（UPC）">
              {proteinuriaSubstage.latest ? (
                <>
                  <p className="text-lg font-semibold print:text-base">
                    {proteinuriaSubstage.latest.upc}
                  </p>
                  <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                    <SubstagePill band={proteinuriaSubstage.latest.band} />（
                    {proteinuriaSubstage.latest.date}）
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatSubstageCount(
                      proteinuriaSubstage.count,
                      proteinuriaSubstage.lastIntervalDays
                    )}
                    {proteinuriaSubstage.latest.isTreating ? '・治療中' : ''}
                  </p>
                  {proteinuriaSubstage.latest.inflammationSigns === 'PRESENT' && (
                    <p className="text-xs text-destructive">該次尿檢有發炎或出血跡象</p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {urineTests.length > 0 ? '尚無 UPC 紀錄' : '尚無尿檢紀錄'}
                </p>
              )}
            </SummaryCard>
          </div>
          {(bloodPressureSubstage.latest || proteinuriaSubstage.latest) && (
            <p className="text-xs text-muted-foreground">
              血壓與 UPC 標籤為最近一次落在的 IRIS
              子分期區間，僅供參考；子分期需由獸醫師依多次量測判斷。
            </p>
          )}

          <section className="space-y-2 break-inside-avoid">
            <h3 className="text-sm font-medium text-muted-foreground">目前用藥與飲食</h3>
            {activePrescriptions === null ? (
              <p role="alert" className="text-sm text-destructive">
                用藥清單讀取失敗，請重新整理頁面；列印前請確認這一區有內容。
              </p>
            ) : activePrescriptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">沒有記錄使用中的用藥或處方飼料。</p>
            ) : (
              <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2 print:grid-cols-2">
                {activePrescriptions.map((item) => {
                  const period = formatPrescriptionPeriod(item)
                  return (
                    <li key={item.id} className="py-0.5">
                      <span className="font-medium">{item.name}</span>
                      <span className="text-xs text-muted-foreground">
                        （{PRESCRIPTION_KIND_LABELS[item.kind]}）
                      </span>
                      {item.dosage && <span>：{item.dosage}</span>}
                      {period && (
                        <span className="ml-1 text-xs text-muted-foreground tabular-nums">
                          {period}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              由飼主依獸醫師指示記錄，劑量與用法請以病歷為準。
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">血檢趨勢</h3>
            {sortedBloodTests.length === 0 ? (
              <p className="text-sm text-muted-foreground">尚無血檢紀錄。</p>
            ) : periodBloodTests.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {REPORT_PERIOD_LABELS[period]}沒有血檢紀錄，可以改選較長的資料範圍。
              </p>
            ) : (
              <>
                {/* 趨勢圖負責呈現走向，表格只列最近幾份實際數值（ADR-014）。列印時兩張圖並排，整區不拆頁；
                  canvas 依欄寬等比例縮放，因為 Chart.js 不會在列印前重繪 */}
                <div className="grid grid-cols-1 gap-3 break-inside-avoid sm:grid-cols-2 print:grid-cols-2 [&_canvas]:print:!h-auto [&_canvas]:print:!w-full">
                  <figure className="space-y-2 rounded-lg border p-3 print:space-y-1 print:p-2">
                    <figcaption className="text-xs font-medium text-muted-foreground">
                      肌酸酐與 SDMA
                    </figcaption>
                    {hasPeriodKidneyMarkers ? (
                      <>
                        <KidneyMarkersChart tests={periodBloodTests} isForReport />
                        <div className="[&_details]:print:hidden">
                          <KidneyMarkersLegend tests={periodBloodTests} />
                        </div>
                      </>
                    ) : (
                      <EmptyChartNote>此範圍的血檢沒有肌酸酐或 SDMA 紀錄。</EmptyChartNote>
                    )}
                  </figure>
                  <figure className="space-y-2 rounded-lg border p-3 print:space-y-1 print:p-2">
                    <figcaption className="text-xs font-medium text-muted-foreground">
                      血磷
                    </figcaption>
                    {hasPeriodPhosphorus ? (
                      <>
                        <PhosphorusChart
                          tests={periodBloodTests}
                          irisStage={catProfile.irisStage}
                          isForReport
                        />
                        <div className="[&_details]:print:hidden">
                          <PhosphorusLimitLegend
                            irisStage={catProfile.irisStage}
                            stageLabel={formatStageNumber(catProfile.irisStage)}
                          />
                        </div>
                      </>
                    ) : (
                      <EmptyChartNote>此範圍的血檢沒有血磷紀錄。</EmptyChartNote>
                    )}
                  </figure>
                </div>

                {/* 手機寬度放不下 8 欄：每份報告一張卡片。平板以上與列印（A4）維持表格，方便獸醫逐列比較 */}
                <ul className="space-y-2 sm:hidden print:hidden">
                  {tableTests.map((test) => {
                    const others = formatOtherResults(test)
                    return (
                      <li key={test.id} className="rounded-lg border p-3">
                        <p className="text-sm font-medium">
                          {test.testDate}
                          {test.hospitalName && (
                            <span className="ml-2 font-normal text-muted-foreground">
                              {test.hospitalName}
                            </span>
                          )}
                        </p>
                        <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1.5 text-sm">
                          {REPORT_TABLE_ANALYTES.map((analyte) => (
                            <div key={analyte} className="min-w-0">
                              <dt className="text-xs text-muted-foreground">
                                {REPORT_COLUMN_LABELS[analyte]}
                              </dt>
                              <dd
                                className={
                                  analyte === 'PHOS' && isPhosphorusFlagged(test)
                                    ? 'font-medium text-destructive'
                                    : undefined
                                }
                              >
                                {formatResultValue(test, analyte)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                        {others !== '—' && (
                          <p className="mt-2 text-xs text-muted-foreground">其他：{others}</p>
                        )}
                      </li>
                    )
                  })}
                </ul>

                {/* 列印時表格整塊不拆開：第一頁放不下就整塊移到下一頁，不會只印出表頭或半張表。
                  選「全部」而超過一頁時仍會跨頁，瀏覽器會在每頁重印表頭 */}
                <div className="hidden overflow-x-auto sm:block print:block print:break-inside-avoid print:overflow-visible">
                  <table className="w-full border-collapse text-left text-sm print:text-xs">
                    <thead>
                      <tr className="border-b">
                        <th
                          scope="col"
                          className="py-1.5 pr-3 print:py-0.5 font-medium whitespace-nowrap"
                        >
                          日期
                        </th>
                        <th
                          scope="col"
                          className="py-1.5 pr-3 print:py-0.5 font-medium whitespace-nowrap"
                        >
                          醫院
                        </th>
                        {REPORT_TABLE_ANALYTES.map((analyte) => (
                          <th
                            key={analyte}
                            scope="col"
                            className="py-1.5 pr-3 print:py-0.5 font-medium whitespace-nowrap"
                          >
                            {REPORT_COLUMN_LABELS[analyte]}
                          </th>
                        ))}
                        <th
                          scope="col"
                          className="py-1.5 pr-3 print:py-0.5 font-medium whitespace-nowrap"
                        >
                          其他項目
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {tableTests.map((test) => (
                        <tr key={test.id} className="break-inside-avoid border-b last:border-0">
                          <td className="py-1.5 pr-3 print:py-0.5 whitespace-nowrap">
                            {test.testDate}
                          </td>
                          {/* 醫院名稱可以換行，但至少保留幾個字寬，不會被擠成一字一行 */}
                          <td className="min-w-[7em] py-1.5 pr-3 print:py-0.5 text-muted-foreground">
                            {test.hospitalName ?? '—'}
                          </td>
                          {REPORT_TABLE_ANALYTES.map((analyte) => (
                            <td
                              key={analyte}
                              className={`py-1.5 pr-3 print:py-0.5 whitespace-nowrap ${analyte === 'PHOS' && isPhosphorusFlagged(test) ? 'font-medium text-destructive' : ''}`}
                            >
                              {formatResultValue(test, analyte)}
                            </td>
                          ))}
                          <td className="py-1.5 pr-3 print:py-0.5">{formatOtherResults(test)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {omittedCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {`表格只列最近 ${tableTests.length} 份；較早的 ${omittedCount} 份未列出（已畫在趨勢圖中），完整紀錄請見 App。`}
                  </p>
                )}
              </>
            )}
          </section>

          {/* AI 回診前整理（ADR-018）：預設不列印，勾選後印在最後一頁 */}
          {isAiIncludedInPrint && savedSummary && <CareSummaryPrintContent saved={savedSummary} />}

          <footer className="border-t pt-3 text-xs text-muted-foreground print:pt-1.5 print:text-[10px] print:leading-snug">
            本系統（PetVitals）僅作為飼主居家健康數據記錄、歷史趨勢可視化與日常照護之輔助工具，不具備獸醫臨床診斷功能，
            亦不構成任何醫療處方與治療建議。系統提供之 IRIS
            分期標準與警戒提示僅供參考，毛孩之確切病情、輸液劑量與處方用藥，
            請務必遵循執業獸醫師之醫囑與指導。
          </footer>
        </div>
      </div>
    </div>
  )
}
