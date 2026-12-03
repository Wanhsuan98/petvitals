'use client'

import { useRouter } from 'next/navigation'
import { useMemo, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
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
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString } from '@/lib/utils'

const RECENT_CARE_WINDOW_DAYS = 14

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

function SummaryCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1 rounded-lg border p-3">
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
  bloodTests
}: {
  catProfile: CatProfile
  dailyCareLogs: DailyCareLog[]
  bloodTests: BloodTest[]
}) {
  const router = useRouter()
  const sortedBloodTests = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically),
    [bloodTests]
  )

  // 本地日期只在瀏覽器取得（SSR 時為空字串），避免伺服器的 UTC 時鐘算出差一天的窗口與產出日期
  const localTime = useLocalTime()
  const todayDate = localTime === null ? '' : toLocalDateString(new Date(localTime))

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
        <h1 className="text-base font-semibold sm:text-lg">回診摘要報告預覽</h1>
        <Button onClick={() => window.print()}>列印 / 匯出 PDF</Button>
      </div>

      <div className="space-y-4 rounded-lg border p-4 sm:p-6 print:rounded-none print:border-none print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b pb-3">
          <div>
            <h2 className="text-xl font-semibold">{catProfile.name} — 回診摘要報告</h2>
            <p className="text-sm text-muted-foreground">
              {IRIS_STAGE_LABELS[catProfile.irisStage]}・目標體重 {catProfile.targetWeightKg}
              kg
            </p>
          </div>
          <p className="text-xs text-muted-foreground">產出日期：{todayDate || '—'}</p>
        </header>

        {weightAlert.isAlert && (
          <div
            role="alert"
            className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm font-medium text-destructive print:bg-transparent"
          >
            體重在近期窗口內下滑了 {weightAlert.dropRate}%，建議優先與獸醫師討論。
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <SummaryCard title="最新體重">
            <p className="text-lg font-semibold">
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
              {catProfile.subQFluidFrequencyPerDay} 次・飲水目標 {catProfile.dailyFluidTargetMl} ml
            </p>
          </SummaryCard>

          <SummaryCard title="最新血磷狀態">
            {latestPhosphorus && latestPhosphorusStatus ? (
              <>
                <p className="text-lg font-semibold">{latestPhosphorus.value} mg/dL</p>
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
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">血檢趨勢</h3>
          {sortedBloodTests.length === 0 ? (
            <p className="text-sm text-muted-foreground">尚無血檢紀錄。</p>
          ) : (
            <>
              {/* 手機寬度放不下 8 欄：每份報告一張卡片。平板以上與列印（A4）維持表格，方便獸醫逐列比較 */}
              <ul className="space-y-2 sm:hidden print:hidden">
                {sortedBloodTests.map((test) => {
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

              <div className="hidden overflow-x-auto sm:block print:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className="py-1.5 pr-3 font-medium whitespace-nowrap">
                        日期
                      </th>
                      <th scope="col" className="py-1.5 pr-3 font-medium whitespace-nowrap">
                        醫院
                      </th>
                      {REPORT_TABLE_ANALYTES.map((analyte) => (
                        <th
                          key={analyte}
                          scope="col"
                          className="py-1.5 pr-3 font-medium whitespace-nowrap"
                        >
                          {REPORT_COLUMN_LABELS[analyte]}
                        </th>
                      ))}
                      <th scope="col" className="py-1.5 pr-3 font-medium whitespace-nowrap">
                        其他項目
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedBloodTests.map((test) => (
                      <tr key={test.id} className="border-b last:border-0">
                        <td className="py-1.5 pr-3 whitespace-nowrap">{test.testDate}</td>
                        {/* 醫院名稱可以換行，但至少保留幾個字寬，不會被擠成一字一行 */}
                        <td className="min-w-[7em] py-1.5 pr-3 text-muted-foreground">
                          {test.hospitalName ?? '—'}
                        </td>
                        {REPORT_TABLE_ANALYTES.map((analyte) => (
                          <td
                            key={analyte}
                            className={`py-1.5 pr-3 whitespace-nowrap ${analyte === 'PHOS' && isPhosphorusFlagged(test) ? 'font-medium text-destructive' : ''}`}
                          >
                            {formatResultValue(test, analyte)}
                          </td>
                        ))}
                        <td className="py-1.5 pr-3">{formatOtherResults(test)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <footer className="border-t pt-3 text-xs text-muted-foreground">
          本系統（PetVitals）僅作為飼主居家健康數據記錄、歷史趨勢可視化與日常照護之輔助工具，不具備獸醫臨床診斷功能，
          亦不構成任何醫療處方與治療建議。系統提供之 IRIS
          分期標準與警戒提示僅供參考，毛孩之確切病情、輸液劑量與處方用藥，
          請務必遵循執業獸醫師之醫囑與指導。
        </footer>
      </div>
    </div>
  )
}
