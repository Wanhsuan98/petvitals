'use client'

import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { useMemo, type ReactNode } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { findLatestResult, toAnalyteSeries } from '@/lib/blood-test-results'
import {
  addSevenDayFluidAverage,
  checkWeightLossAlert,
  compareBloodTestsChronologically,
  evaluatePhosphorusStatus,
  evaluateStageHint,
  groupDailyCareLogsByDate,
  isPhosphorusOutOfTarget,
  PHOSPHORUS_STATUS_LABELS
} from '@/lib/clinical'
import type {
  BloodPressureReading,
  BloodTest,
  CatProfile,
  DailyCareLog,
  UrineTest
} from '@/lib/schemas'
import { summarizeBloodPressureSubstage, summarizeProteinuriaSubstage } from '@/lib/iris-substage'
import { OTHER_ANALYTE_PREVIEW_LIMIT, summarizeOtherAnalytes } from '@/lib/analyte-trends'
import { formatUrineResults } from '@/lib/urine-test'
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString } from '@/lib/utils'

import { Sparkline } from '@/components/sparkline'

import { formatStageNumber } from './blood-test-summary'
import { localDateOf } from './records-period'
import { SubstagePill } from './substage-panels'

// 紀錄頁摘要（ADR-012）：每一類資料一張卡片，只放最新的數值與日期，點進去才看趨勢圖與完整歷史。
// 頁面一屏看得完，之後新增的項目（第 3c 步子分期、其他血檢項目）都有固定的位置

const SPARKLINE_POINTS = 6

// 今年的日期只寫月日，其他年份寫完整日期，避免把去年的紀錄看成今年
export function formatShortDate(date: string, today: string): string {
  const [year, month, day] = date.split('-')
  return year === today.slice(0, 4) ? `${month}/${day}` : `${year}/${month}/${day}`
}

function SummaryCard({
  href,
  title,
  date,
  children,
  aside
}: {
  href: string
  title: string
  date?: string
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <Link
      href={href}
      className="flex min-h-20 items-center gap-3 rounded-2xl border bg-card p-4 shadow-[var(--card-shadow)] transition-[background-color,scale] hover:bg-secondary/50 active:scale-[0.99] active:bg-secondary/50"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-semibold">{title}</span>
          {date && <span className="text-xs text-muted-foreground">{date}</span>}
        </div>
        {children}
      </div>
      {aside}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  )
}

function EmptyValue({ text = '尚未記錄' }: { text?: string }) {
  return <p className="text-sm text-muted-foreground">{text}</p>
}

export function RecordsSummary({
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
  // 伺服器端的台北日期：還沒取得裝置本地日期時使用
  serverToday: string
}) {
  const localTime = useLocalTime()
  const isLocalReady = localTime !== null
  const today = isLocalReady ? toLocalDateString(new Date(localTime)) : serverToday
  const irisStage = catProfile.irisStage

  const sortedTests = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically),
    [bloodTests]
  )
  const latestCreatinine = findLatestResult(bloodTests, 'CREA')
  const latestSdma = findLatestResult(bloodTests, 'SDMA')
  const latestPhosphorus = findLatestResult(bloodTests, 'PHOS')
  const phosphorusStatus = latestPhosphorus
    ? evaluatePhosphorusStatus(irisStage, latestPhosphorus.value)
    : null
  const creatinineTrend = toAnalyteSeries(sortedTests, 'CREA')
    .slice(-SPARKLINE_POINTS)
    .map((point) => point.y)
  const phosphorusTrend = toAnalyteSeries(sortedTests, 'PHOS')
    .slice(-SPARKLINE_POINTS)
    .map((point) => point.y)
  // 腎指標卡片的日期：肌酸酐與 SDMA 中較新的那一次
  const kidneyDate = [latestCreatinine?.test.testDate, latestSdma?.test.testDate]
    .filter((date): date is string => date !== undefined)
    .sort()
    .at(-1)
  const latestTest = sortedTests.at(-1)

  // 讀取時都已由新到舊排列
  const [latestReading] = bloodPressureReadings
  const [latestUrineTest] = urineTests
  // 子分期參考：血壓只看醫院量，蛋白尿只看有驗 UPC 的尿檢（ADR-011 第 3c 步）
  const bloodPressureSubstage = summarizeBloodPressureSubstage(
    bloodPressureReadings.map((reading) => ({
      ...reading,
      date: localDateOf(reading.measuredAt, isLocalReady)
    }))
  )
  const proteinuriaSubstage = summarizeProteinuriaSubstage(urineTests)
  const otherAnalytes = summarizeOtherAnalytes(bloodTests)

  const dailyPoints = useMemo(() => groupDailyCareLogsByDate(dailyCareLogs), [dailyCareLogs])
  const latestWeightPoint = [...dailyPoints].reverse().find((point) => point.weightKg !== undefined)
  const latestFluidAverage = addSevenDayFluidAverage(dailyPoints).at(-1)?.fluidAvgMl
  const weightAlert = useMemo(
    () => checkWeightLossAlert(dailyCareLogs, isLocalReady ? today : ''),
    [dailyCareLogs, isLocalReady, today]
  )

  // 分期提示永遠看全部資料。肌酸酐與 SDMA 各自取該項目最新的一筆，可能來自不同次檢驗，所以各自標示日期
  // 一般函式即可：React Compiler 會自動快取，手動 useMemo 依賴每次渲染都重新產生的物件反而無效
  function buildStageReviewHint(): string | null {
    const hint = evaluateStageHint(irisStage, {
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
    return `最近一次驗到的${markerText}落在 IRIS ${formatStageNumber(hint.suggestedStage)}範圍，高於目前設定的${formatStageNumber(irisStage)}。單次數值不能決定分期，可能需要和獸醫師確認分期是否要調整。`
  }
  const stageReviewHint = buildStageReviewHint()

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        {/* 頁面包含照護趨勢、血檢、血壓與尿檢，標題不只寫「血檢」 */}
        <h1 className="text-xl font-semibold">健康紀錄</h1>
        {/* 按鈕只有 28px 高，用透明的 ::after 把觸控範圍往外撐到約 44px（Apple HIG 建議值），
            外觀不變；左右各撐 4px，剛好等於兩顆按鈕的間距，不會互相重疊 */}
        <div className="flex gap-2 [&>*]:relative [&>*]:after:absolute [&>*]:after:-inset-x-1 [&>*]:after:-inset-y-2">
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/report/${catProfile.id}`}>回診報告</Link>}
          />
          <Button
            size="sm"
            nativeButton={false}
            render={<Link href="/records/new?from=records">新增血檢</Link>}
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

      <section className="space-y-2.5">
        <h2 className="text-sm font-medium text-muted-foreground">腎臟追蹤</h2>

        <SummaryCard
          href="/records/kidney"
          title="腎指標"
          date={kidneyDate && formatShortDate(kidneyDate, today)}
          aside={<Sparkline values={creatinineTrend} color="var(--chart-2)" />}
        >
          {latestCreatinine || latestSdma ? (
            <p className="text-sm text-muted-foreground">
              {latestCreatinine && (
                <>
                  肌酸酐{' '}
                  <span className="text-xl font-bold text-foreground tabular-nums">
                    {latestCreatinine.value}
                  </span>{' '}
                  mg/dL
                </>
              )}
              {latestCreatinine && latestSdma && '　'}
              {latestSdma && (
                <>
                  SDMA{' '}
                  <span className="font-semibold text-foreground tabular-nums">
                    {latestSdma.value}
                  </span>
                </>
              )}
            </p>
          ) : (
            <EmptyValue />
          )}
        </SummaryCard>

        <SummaryCard
          href="/records/phosphorus"
          title="血磷"
          date={latestPhosphorus && formatShortDate(latestPhosphorus.test.testDate, today)}
          aside={<Sparkline values={phosphorusTrend} color="var(--chart-3)" />}
        >
          {latestPhosphorus ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm text-muted-foreground">
                <span className="text-xl font-bold text-foreground tabular-nums">
                  {latestPhosphorus.value}
                </span>{' '}
                mg/dL
              </p>
              {phosphorusStatus && isPhosphorusOutOfTarget(phosphorusStatus.status) && (
                <Badge variant="destructive">{`血磷${PHOSPHORUS_STATUS_LABELS[phosphorusStatus.status]}`}</Badge>
              )}
            </div>
          ) : (
            <EmptyValue />
          )}
        </SummaryCard>

        <div className="grid grid-cols-2 gap-2.5">
          <SummaryCard
            href="/records/blood-pressure"
            title="血壓"
            date={
              latestReading &&
              formatShortDate(localDateOf(latestReading.measuredAt, isLocalReady), today)
            }
          >
            {latestReading ? (
              <>
                <p className="text-sm text-muted-foreground">
                  <span className="text-xl font-bold text-foreground tabular-nums">
                    {latestReading.systolicMmHg}
                  </span>{' '}
                  mmHg
                </p>
                <p className="text-xs text-muted-foreground">
                  共 {bloodPressureReadings.length} 次量測
                  {latestReading.isTreating ? '・治療中' : ''}
                </p>
                {bloodPressureSubstage.latest && (
                  <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                    醫院量 <SubstagePill band={bloodPressureSubstage.latest.band} />
                  </p>
                )}
              </>
            ) : (
              <EmptyValue />
            )}
          </SummaryCard>

          <SummaryCard
            href="/records/urine-tests"
            title="尿檢"
            date={latestUrineTest && formatShortDate(latestUrineTest.testDate, today)}
          >
            {latestUrineTest ? (
              <>
                <p className="text-sm font-semibold tabular-nums">
                  {formatUrineResults(latestUrineTest)}
                </p>
                <p className="text-xs text-muted-foreground">
                  共 {urineTests.length} 次{latestUrineTest.isTreating ? '・治療中' : ''}
                </p>
                {proteinuriaSubstage.latest && (
                  <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                    UPC <SubstagePill band={proteinuriaSubstage.latest.band} />
                  </p>
                )}
              </>
            ) : (
              <EmptyValue />
            )}
          </SummaryCard>
        </div>

        <SummaryCard
          href="/records/analytes"
          title="其他血檢項目"
          date={otherAnalytes ? formatShortDate(otherAnalytes.testDate, today) : undefined}
        >
          {otherAnalytes ? (
            <p className="text-sm text-muted-foreground">
              {otherAnalytes.preview}
              {otherAnalytes.count > OTHER_ANALYTE_PREVIEW_LIMIT && ` 等 ${otherAnalytes.count} 項`}
            </p>
          ) : (
            <EmptyValue text="BUN、HCT、電解質等，尚未記錄" />
          )}
        </SummaryCard>
      </section>

      <section className="space-y-2.5">
        <h2 className="text-sm font-medium text-muted-foreground">日常照護與報告</h2>

        <SummaryCard
          href="/records/weight"
          title="體重 vs 輸液量"
          date={latestWeightPoint && formatShortDate(latestWeightPoint.date, today)}
        >
          {latestWeightPoint || latestFluidAverage !== undefined ? (
            <p className="text-sm text-muted-foreground">
              {[
                latestWeightPoint?.weightKg !== undefined
                  ? `${latestWeightPoint.weightKg} kg`
                  : undefined,
                latestFluidAverage !== undefined
                  ? `輸液 7 天平均 ${latestFluidAverage} ml`
                  : undefined
              ]
                .filter(Boolean)
                .join('・')}
            </p>
          ) : (
            <EmptyValue text="尚無照護紀錄，到「打卡」頁記錄" />
          )}
        </SummaryCard>

        <SummaryCard href="/records/blood-tests" title="血檢報告">
          {latestTest ? (
            <p className="text-sm text-muted-foreground">
              {bloodTests.length} 份・最近 {formatShortDate(latestTest.testDate, today)}
              {latestTest.hospitalName ? ` ${latestTest.hospitalName}` : ''}
            </p>
          ) : (
            <EmptyValue text="尚未記錄，可以拍照讓 AI 辨識報告" />
          )}
        </SummaryCard>
      </section>

      <p className="text-xs text-muted-foreground">
        警示與分期提示僅供參考，不構成醫療建議。
        <Link
          href="/service?from=records#medical-disclaimer"
          className="underline underline-offset-4"
        >
          醫療免責聲明
        </Link>
      </p>
    </div>
  )
}
