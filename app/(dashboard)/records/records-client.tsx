'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useMemo, useState } from 'react'

import { ConfirmDeleteButton } from '@/components/confirm-delete-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  addSevenDayFluidAverage,
  checkWeightLossAlert,
  compareBloodTestsChronologically,
  evaluatePhosphorusStatus,
  isPhosphorusOutOfTarget,
  PHOSPHORUS_STATUS_LABELS,
  evaluateStageHint,
  groupDailyCareLogsByDate,
  groupDailyPointsByWeek
} from '@/lib/clinical'
import {
  getPeriodStartDate,
  isOnOrAfter,
  parseRecordsPeriod,
  RECORDS_PERIOD_LABELS,
  RECORDS_PERIODS,
  type RecordsPeriod
} from '@/lib/records-period'
import { findLatestResult, formatResultValue, getResultValue } from '@/lib/blood-test-results'
import { describeBloodPressureReading } from '@/lib/blood-pressure'
import { describeUrineTest, formatUrineResults } from '@/lib/urine-test'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  BLOOD_TEST_ANALYTES,
  type BloodPressureReading,
  type BloodTest,
  type BloodTestAnalyte,
  type CatProfile,
  type DailyCareLog,
  type UrineTest
} from '@/lib/schemas'
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString, toTaipeiDateString } from '@/lib/utils'

import { deleteBloodTestAction } from './actions'
import { deleteBloodPressureAction } from './blood-pressure/actions'
import { deleteUrineTestAction } from './urine-tests/actions'
import {
  KidneyMarkersChart,
  InstrumentLegend,
  KidneyMarkersLegend,
  PhosphorusChart,
  PhosphorusLimitLegend,
  WeightFluidChart
} from './trend-charts'

function formatStageNumber(stage: CatProfile['irisStage']): string {
  return `第 ${stage.replace('STAGE_', '')} 期`
}

const BLOOD_TEST_PAGE_SIZE = 10

// 各張趨勢圖畫的項目，儀器圖例要用同一組
const KIDNEY_CHART_ANALYTES = ['CREA', 'SDMA'] as const
const PHOSPHORUS_CHART_ANALYTES = ['PHOS'] as const

// 腎指標一律列出，沒驗的顯示「未測」，讓使用者分得出「沒驗」和「忘了填」；
// 其他項目只列出有驗的，避免一排「未測」
const ALWAYS_SHOWN_ANALYTES = ['BUN', 'CREA', 'PHOS'] as const

function BloodTestResultSummary({ test }: { test: BloodTest }) {
  const shown = BLOOD_TEST_ANALYTES.filter(
    (analyte) =>
      (ALWAYS_SHOWN_ANALYTES as readonly BloodTestAnalyte[]).includes(analyte) ||
      test.results.some((result) => result.analyte === analyte)
  )
  return (
    <p className="text-muted-foreground">
      {shown
        .map(
          (analyte) =>
            `${BLOOD_TEST_ANALYTE_SPECS[analyte].shortLabel} ${formatResultValue(test, analyte)}`
        )
        .join('・')}
    </p>
  )
}

function PeriodFilter({
  period,
  onChange
}: {
  period: RecordsPeriod
  onChange: (period: RecordsPeriod) => void
}) {
  return (
    <div role="group" aria-label="時間範圍" className="flex flex-wrap gap-2">
      {RECORDS_PERIODS.map((option) => (
        <Button
          key={option}
          size="sm"
          variant={option === period ? 'default' : 'outline'}
          aria-pressed={option === period}
          onClick={() => onChange(option)}
        >
          {RECORDS_PERIOD_LABELS[option]}
        </Button>
      ))}
    </div>
  )
}

function BloodTestActions({
  id,
  testDate,
  period
}: {
  id: string
  testDate: string
  period: RecordsPeriod
}) {
  return (
    <div className="flex flex-wrap items-start gap-2 pt-1">
      <Button
        variant="outline"
        size="sm"
        nativeButton={false}
        render={
          // 帶著目前的篩選，編輯完回到紀錄頁時保留原本的時間範圍
          <Link
            href={`/records/${id}/edit?range=${period}`}
            aria-label={`編輯 ${testDate} 的血檢紀錄`}
          >
            編輯
          </Link>
        }
      />
      <ConfirmDeleteButton
        itemLabel={`${testDate} 的血檢紀錄`}
        onDelete={() => deleteBloodTestAction({ status: 'idle' }, id)}
      />
    </div>
  )
}

// 血壓的日期與時間依裝置本地時間顯示。還沒取得本地時間（SSR 與 hydration 首次渲染）時改用台北日期：
// 伺服器的時區（例如 UTC）和裝置不同，直接用本地時區算會讓深夜的紀錄落在不同日期，造成 hydration 不一致
function measuredDate(measuredAt: string, isLocalReady: boolean): string {
  const date = new Date(measuredAt)
  return isLocalReady ? toLocalDateString(date) : toTaipeiDateString(date)
}

function formatMeasuredAt(measuredAt: string, isLocalReady: boolean): string {
  const date = measuredDate(measuredAt, isLocalReady)
  if (!isLocalReady) return date
  const time = new Date(measuredAt).toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
  return `${date} ${time}`
}

function BloodPressureSection({
  readings,
  periodStart,
  period,
  isLocalReady,
  onShowAll
}: {
  readings: BloodPressureReading[]
  periodStart: string | null
  period: RecordsPeriod
  isLocalReady: boolean
  onShowAll: () => void
}) {
  // 依裝置本地日期篩選，和血檢清單用同一個時間範圍
  const periodReadings = readings.filter((reading) =>
    isOnOrAfter(measuredDate(reading.measuredAt, isLocalReady), periodStart)
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between">
          <span>血壓</span>
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/records/blood-pressure/new?range=${period}`}>新增血壓</Link>}
          />
        </CardTitle>
      </CardHeader>
      <CardContent>
        {readings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            尚無血壓紀錄。獸醫幫貓量完血壓後，可以把收縮壓記在這裡。
          </p>
        ) : periodReadings.length === 0 ? (
          // 和血檢清單一樣：期間內沒有、但更早有紀錄時，提供切到「全部」的捷徑
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">這段期間沒有血壓紀錄。</p>
            {period !== 'all' && (
              <Button size="sm" variant="outline" onClick={onShowAll}>
                查看全部紀錄
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y">
            {periodReadings.map((reading) => {
              const { id } = reading
              const when = formatMeasuredAt(reading.measuredAt, isLocalReady)
              return (
                <li key={id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-sm text-muted-foreground">{when}</span>
                    <span className="font-medium tabular-nums">{reading.systolicMmHg} mmHg</span>
                    {reading.isTreating && <Badge variant="secondary">治療中</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {describeBloodPressureReading(reading)}
                    {reading.notes ? `・${reading.notes}` : ''}
                  </p>
                  {id && (
                    <div className="flex flex-wrap items-start gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={
                          <Link
                            href={`/records/blood-pressure/${id}/edit?range=${period}`}
                            aria-label={`編輯 ${when} 的血壓紀錄`}
                          >
                            編輯
                          </Link>
                        }
                      />
                      <ConfirmDeleteButton
                        itemLabel={`${when} 的血壓紀錄`}
                        onDelete={() => deleteBloodPressureAction({ status: 'idle' }, id)}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function UrineTestSection({
  tests,
  periodStart,
  period,
  onShowAll
}: {
  tests: UrineTest[]
  periodStart: string | null
  period: RecordsPeriod
  onShowAll: () => void
}) {
  // 檢驗日期是 YYYY-MM-DD，和血檢清單一樣直接比對，不受時區影響
  const periodTests = tests.filter((test) => isOnOrAfter(test.testDate, periodStart))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between">
          <span>尿檢</span>
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/records/urine-tests/new?range=${period}`}>新增尿檢</Link>}
          />
        </CardTitle>
      </CardHeader>
      <CardContent>
        {tests.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            尚無尿檢紀錄。回診驗了尿比重（USG）或 UPC 後，可以記在這裡。
          </p>
        ) : periodTests.length === 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">這段期間沒有尿檢紀錄。</p>
            {period !== 'all' && (
              <Button size="sm" variant="outline" onClick={onShowAll}>
                查看全部紀錄
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y">
            {periodTests.map((test) => {
              const { id } = test
              const description = [describeUrineTest(test), test.notes]
                .filter((part): part is string => Boolean(part))
                .join('・')
              return (
                <li key={id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-sm text-muted-foreground">{test.testDate}</span>
                    <span className="font-medium tabular-nums">{formatUrineResults(test)}</span>
                    {test.isTreating && <Badge variant="secondary">治療中</Badge>}
                    {test.hospitalName && (
                      <span className="text-xs text-muted-foreground">{test.hospitalName}</span>
                    )}
                  </div>
                  {description && <p className="text-xs text-muted-foreground">{description}</p>}
                  {id && (
                    <div className="flex flex-wrap items-start gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={
                          <Link
                            href={`/records/urine-tests/${id}/edit?range=${period}`}
                            aria-label={`編輯 ${test.testDate} 的尿檢紀錄`}
                          >
                            編輯
                          </Link>
                        }
                      />
                      <ConfirmDeleteButton
                        itemLabel={`${test.testDate} 的尿檢紀錄`}
                        onDelete={() => deleteUrineTestAction({ status: 'idle' }, id)}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function RecordsClient({
  catProfile,
  dailyCareLogs,
  bloodTests,
  bloodPressureReadings,
  urineTests,
  serverToday
}: {
  catProfile: CatProfile
  dailyCareLogs: DailyCareLog[]
  bloodTests: BloodTest[]
  bloodPressureReadings: BloodPressureReading[]
  urineTests: UrineTest[]
  // 伺服器端的台北日期：還沒取得裝置本地日期（SSR 與 hydration 首次渲染）時當作篩選基準，
  // 避免圖表與清單先畫出全部資料再縮回去。最多差一天，對「近 N 個月」的篩選沒有影響
  serverToday: string
}) {
  const localTime = useLocalTime()
  const todayDate = localTime === null ? '' : toLocalDateString(new Date(localTime))

  // 篩選狀態以網址為準：重新整理、從編輯頁返回都保留。切換時用 replaceState 只改網址，
  // 不重新向伺服器取資料（篩選在 client 端對已取得的資料計算），也不在瀏覽紀錄多塞一筆
  const period = parseRecordsPeriod(useSearchParams().get('range'))
  const periodStart = getPeriodStartDate(period, todayDate || serverToday)

  // 顯示筆數跟著篩選走：記下是哪個篩選的筆數，篩選不同就回到 10 筆（例如網址被其他方式改掉）
  const [shownBloodTests, setShownBloodTests] = useState({
    period,
    count: BLOOD_TEST_PAGE_SIZE
  })
  const shownCount =
    shownBloodTests.period === period ? shownBloodTests.count : BLOOD_TEST_PAGE_SIZE

  // 每次切換都重設為 10 筆：只靠上面的比對的話，「6 個月按顯示更多 → 全部 → 切回 6 個月」
  // 會恢復成之前的 20 筆
  function changePeriod(nextPeriod: RecordsPeriod) {
    setShownBloodTests({ period: nextPeriod, count: BLOOD_TEST_PAGE_SIZE })
    window.history.replaceState(null, '', `?range=${nextPeriod}`)
  }
  const weightAlert = useMemo(
    () => checkWeightLossAlert(dailyCareLogs, todayDate),
    [dailyCareLogs, todayDate]
  )
  const dailyPoints = useMemo(() => groupDailyCareLogsByDate(dailyCareLogs), [dailyCareLogs])
  const sortedBloodTests = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically),
    [bloodTests]
  )

  // 圖表與清單用篩選後的資料；分期提示與體重警報仍用全部資料（見下方與 ADR-009）
  // 近 3／6 個月每天一個點（輸液畫 7 天平均），近 1 年／全部改成每週一個點。
  // 7 天平均要先用全部資料算再篩選，區間開頭幾天才不會只平均到區間內的資料
  const isWeeklyTrend = period === '1y' || period === 'all'
  const weightFluidTrend = useMemo(() => {
    if (isWeeklyTrend) {
      return groupDailyPointsByWeek(
        dailyPoints.filter((point) => isOnOrAfter(point.date, periodStart))
      )
    }
    return addSevenDayFluidAverage(dailyPoints).filter((point) =>
      isOnOrAfter(point.date, periodStart)
    )
  }, [dailyPoints, periodStart, isWeeklyTrend])
  const periodBloodTests = useMemo(
    () => sortedBloodTests.filter((test) => isOnOrAfter(test.testDate, periodStart)),
    [sortedBloodTests, periodStart]
  )
  const hasPeriodKidneyMarkers = periodBloodTests.some(
    (test) =>
      getResultValue(test, 'CREA') !== undefined || getResultValue(test, 'SDMA') !== undefined
  )
  const hasPeriodPhosphorus = periodBloodTests.some(
    (test) => getResultValue(test, 'PHOS') !== undefined
  )
  const periodBloodTestsNewestFirst = useMemo(
    () => [...periodBloodTests].reverse(),
    [periodBloodTests]
  )
  const visibleBloodTests = periodBloodTestsNewestFirst.slice(0, shownCount)
  // 分期提示永遠看全部資料，不受時間篩選影響。肌酸酐與 SDMA 各自取該項目最新的一筆，
  // 兩者可能來自不同次檢驗，所以各自標示檢驗日期（ADR-011 決策 5）
  const stageReviewHint = useMemo(() => {
    const latestCreatinine = findLatestResult(bloodTests, 'CREA')
    const latestSdma = findLatestResult(bloodTests, 'SDMA')
    const hint = evaluateStageHint(catProfile.irisStage, {
      creatinine: latestCreatinine?.value,
      sdma: latestSdma?.value
    })
    if (!hint.shouldSuggestReview) return null

    const markerText = hint.markers
      .map((marker) =>
        marker === 'creatinine'
          ? `肌酸酐 ${latestCreatinine?.value} mg/dL（${latestCreatinine?.test.testDate}）`
          : `SDMA ${latestSdma?.value} µg/dL（${latestSdma?.test.testDate}）`
      )
      .join('、')
    return `最近一次驗到的${markerText}落在 IRIS ${formatStageNumber(hint.suggestedStage)}範圍，高於目前設定的${formatStageNumber(catProfile.irisStage)}。單次數值不能決定分期，可能需要和獸醫師確認分期是否要調整。`
  }, [bloodTests, catProfile.irisStage])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        {/* 頁面包含照護趨勢、血檢與血壓，標題不只寫「血檢」 */}
        <h1 className="text-xl font-semibold">健康紀錄</h1>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/report/${catProfile.id}`}>回診報告</Link>}
          />
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href={`/records/new?range=${period}`}>新增血檢</Link>}
          />
        </div>
      </div>

      {weightAlert.isAlert && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
        >
          體重在近期窗口內下滑了 {weightAlert.dropRate}%，建議留意並諮詢獸醫師。
        </div>
      )}

      {stageReviewHint && (
        <div role="status" className="rounded-lg border bg-secondary p-3 text-sm">
          {stageReviewHint}
        </div>
      )}

      <PeriodFilter period={period} onChange={changePeriod} />

      <Card>
        <CardHeader>
          <CardTitle>體重 vs 輸液量</CardTitle>
        </CardHeader>
        <CardContent>
          {weightFluidTrend.length > 0 ? (
            <WeightFluidChart points={weightFluidTrend} isWeekly={isWeeklyTrend} />
          ) : dailyPoints.length > 0 ? (
            <p className="text-sm text-muted-foreground">這段期間沒有照護紀錄。</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              尚無照護紀錄，先到「打卡」頁記錄體重與輸液量後這裡會出現趨勢圖。
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>腎指標</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {hasPeriodKidneyMarkers ? (
            <>
              <KidneyMarkersChart tests={periodBloodTests} />
              <KidneyMarkersLegend tests={periodBloodTests} />
              <InstrumentLegend tests={periodBloodTests} analytes={KIDNEY_CHART_ANALYTES} />
            </>
          ) : periodBloodTests.length > 0 ? (
            <p className="text-sm text-muted-foreground">這段期間沒有驗肌酸酐或 SDMA。</p>
          ) : sortedBloodTests.length > 0 ? (
            <p className="text-sm text-muted-foreground">這段期間沒有血檢紀錄。</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              尚無血檢紀錄，點右上角「新增血檢」開始記錄。
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>血磷</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {hasPeriodPhosphorus ? (
            <>
              <PhosphorusChart tests={periodBloodTests} irisStage={catProfile.irisStage} />
              <PhosphorusLimitLegend
                irisStage={catProfile.irisStage}
                stageLabel={formatStageNumber(catProfile.irisStage)}
              />
              <InstrumentLegend tests={periodBloodTests} analytes={PHOSPHORUS_CHART_ANALYTES} />
            </>
          ) : periodBloodTests.length > 0 ? (
            <p className="text-sm text-muted-foreground">這段期間沒有驗血磷。</p>
          ) : sortedBloodTests.length > 0 ? (
            <p className="text-sm text-muted-foreground">這段期間沒有血檢紀錄。</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              尚無血檢紀錄，點右上角「新增血檢」開始記錄。
            </p>
          )}
        </CardContent>
      </Card>

      <BloodPressureSection
        readings={bloodPressureReadings}
        periodStart={periodStart}
        period={period}
        isLocalReady={localTime !== null}
        onShowAll={() => changePeriod('all')}
      />

      <UrineTestSection
        tests={urineTests}
        periodStart={periodStart}
        period={period}
        onShowAll={() => changePeriod('all')}
      />

      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">歷史血檢清單</h2>
          {periodBloodTests.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {`顯示 ${visibleBloodTests.length} / ${periodBloodTests.length} 筆`}
            </p>
          )}
        </div>
        {sortedBloodTests.length === 0 ? (
          <p className="text-sm text-muted-foreground">尚無血檢紀錄。</p>
        ) : periodBloodTests.length === 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">這段期間沒有血檢紀錄。</p>
            {period !== 'all' && (
              <Button size="sm" variant="outline" onClick={() => changePeriod('all')}>
                查看全部紀錄
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {visibleBloodTests.map((test: BloodTest) => {
              const phosphorus = getResultValue(test, 'PHOS')
              const phosphorusStatus =
                phosphorus === undefined
                  ? null
                  : evaluatePhosphorusStatus(catProfile.irisStage, phosphorus)
              return (
                <Card key={test.id} size="sm">
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between font-medium">
                      <span>{test.testDate}</span>
                      {test.hospitalName && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {test.hospitalName}
                        </span>
                      )}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <BloodTestResultSummary test={test} />
                    {phosphorusStatus ? (
                      <>
                        <Badge
                          variant={
                            isPhosphorusOutOfTarget(phosphorusStatus.status)
                              ? 'destructive'
                              : phosphorusStatus.status === 'INVALID'
                                ? 'outline'
                                : 'secondary'
                          }
                        >
                          {`血磷${PHOSPHORUS_STATUS_LABELS[phosphorusStatus.status]}`}
                        </Badge>
                        <p className="text-xs text-muted-foreground">{phosphorusStatus.message}</p>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">這次沒有驗血磷。</p>
                    )}
                    {test.id && (
                      <BloodTestActions id={test.id} testDate={test.testDate} period={period} />
                    )}
                  </CardContent>
                </Card>
              )
            })}
            {visibleBloodTests.length < periodBloodTests.length && (
              <Button
                variant="outline"
                className="w-full"
                onClick={() =>
                  setShownBloodTests({ period, count: shownCount + BLOOD_TEST_PAGE_SIZE })
                }
              >
                顯示更多
              </Button>
            )}
          </div>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        警示與分期提示僅供參考，不構成醫療建議。
        <Link href="/service#medical-disclaimer" className="underline underline-offset-4">
          醫療免責聲明
        </Link>
      </p>
    </div>
  )
}
