'use client'

import { useSearchParams } from 'next/navigation'
import { useMemo } from 'react'

import { RecordList, RecordRowLink } from '@/components/record-list'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  isOtherTrendAnalyte,
  listRecordedAnalytes,
  resolveSelectedAnalyte,
  type OtherTrendAnalyte
} from '@/lib/analyte-trends'
import {
  findLatestResult,
  findResult,
  formatReferenceRange,
  formatReportedRaw,
  formatResultValue,
  resultUnit
} from '@/lib/blood-test-results'
import { compareBloodTestsChronologically } from '@/lib/clinical'
import { isOnOrAfter } from '@/lib/records-period'
import { BLOOD_TEST_ANALYTE_SPECS, type BloodTest } from '@/lib/schemas'

import { EmptyPeriod, PeriodFilter, useRecordsPeriod } from '../records-period'
import { reportHref } from '../report-origin'
import { AnalyteTrendChart, InstrumentLegend } from '../trend-charts'

// 選單收合時顯示的文字：沒有傳入時 Select 會直接顯示代碼（例如「TCO2」）
function getAnalyteLabel(value: unknown): string {
  return isOtherTrendAnalyte(value) ? BLOOD_TEST_ANALYTE_SPECS[value].label : ''
}

// 選的項目放在網址 ?item=（ADR-017），和時間篩選一樣只改網址、不重新向伺服器取資料，
// 重新整理、從報告內頁返回都保留。保留網址上其他參數
function replaceSearchParam(key: string, value: string): void {
  const params = new URLSearchParams(window.location.search)
  params.set(key, value)
  window.history.replaceState(null, '', `?${params.toString()}`)
}

export function AnalytesClient({
  bloodTests,
  serverToday
}: {
  bloodTests: BloodTest[]
  serverToday: string
}) {
  const { period, periodStart, changePeriod } = useRecordsPeriod(serverToday)
  const sortedTests = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically),
    [bloodTests]
  )
  const recorded = listRecordedAnalytes(sortedTests)
  const selected = resolveSelectedAnalyte(useSearchParams().get('item'), recorded)

  if (selected === null) {
    return (
      <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
        尚無 BUN、HCT、電解質等其他血檢項目的紀錄。新增血檢時填入這些項目，這裡就會畫出趨勢圖。
      </p>
    )
  }

  return (
    <AnalyteDetail
      sortedTests={sortedTests}
      recorded={recorded}
      selected={selected}
      period={period}
      periodStart={periodStart}
      changePeriod={changePeriod}
    />
  )
}

function AnalyteDetail({
  sortedTests,
  recorded,
  selected,
  period,
  periodStart,
  changePeriod
}: {
  sortedTests: BloodTest[]
  recorded: OtherTrendAnalyte[]
  selected: OtherTrendAnalyte
} & Pick<ReturnType<typeof useRecordsPeriod>, 'period' | 'periodStart' | 'changePeriod'>) {
  const spec = BLOOD_TEST_ANALYTE_SPECS[selected]
  const periodTests = sortedTests.filter((test) => isOnOrAfter(test.testDate, periodStart))
  // 清單由新到舊，只列這段期間有驗這個項目的檢驗（含只有原始寫法、沒有數值的）
  const rows = periodTests.filter((test) => findResult(test, selected) !== undefined).reverse()
  const hasPeriodValues = rows.some((test) => findResult(test, selected)?.value !== undefined)
  const latest = findLatestResult(sortedTests, selected)
  const latestResult = latest && findResult(latest.test, selected)
  // 參考區間跟著報告上的單位；數值是換算過的時候，另外列出報告上的寫法，避免拿不同單位比對
  const latestReference = latestResult && formatReferenceRange(latestResult)
  const latestRaw = latestResult && formatReportedRaw(latestResult, selected)

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="analyte">項目</Label>
        <Select
          value={selected}
          onValueChange={(value) => {
            if (isOtherTrendAnalyte(value)) replaceSearchParam('item', value)
          }}
        >
          <SelectTrigger id="analyte" className="w-full">
            <SelectValue>{getAnalyteLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {recorded.map((analyte) => (
              <SelectItem key={analyte} value={analyte}>
                {BLOOD_TEST_ANALYTE_SPECS[analyte].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">只列出有記錄過的項目。</p>
      </div>

      {latest && (
        <div className="space-y-0.5 rounded-2xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">最近一次（{latest.test.testDate}）</p>
          <p className="text-sm text-muted-foreground">
            <span className="text-xl font-bold text-foreground tabular-nums">{latest.value}</span>{' '}
            {spec.unit}
          </p>
          {latestRaw && (
            <p className="text-xs text-muted-foreground">{`報告上為 ${latestRaw}（已換算）`}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {latestReference ? `報告上的參考區間：${latestReference}` : '這次報告沒有記錄參考區間'}
          </p>
        </div>
      )}

      <PeriodFilter period={period} onChange={changePeriod} />

      <Card>
        <CardContent className="space-y-2">
          {hasPeriodValues ? (
            <>
              <AnalyteTrendChart tests={periodTests} analyte={selected} />
              <InstrumentLegend tests={periodTests} analytes={[selected]} />
              <p className="text-xs text-muted-foreground">
                不畫參考區間：各檢驗室、儀器的參考區間不同，點選資料點可看該次報告的參考區間。
                {selected === 'BUN' && ' BUN 受飲食與脫水影響較大，判讀請搭配肌酸酐。'}
              </p>
            </>
          ) : rows.length > 0 ? (
            // 這段期間有驗，但只有報告上的寫法（例如「>16」），沒有數值可以畫圖；清單照樣列出
            <p className="text-sm text-muted-foreground">
              這段期間的結果只有報告上的寫法（例如「&gt;16」），沒有可以畫圖的數值，請見下方清單。
            </p>
          ) : (
            <EmptyPeriod
              label={`「${spec.label}」的紀錄`}
              period={period}
              onShowAll={() => changePeriod('all')}
            />
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">歷次數值（點選看整份報告）</h2>
          <RecordList>
            {rows.map((test) => {
              const result = findResult(test, selected)
              const raw = result && formatReportedRaw(result, selected)
              const reference = result && formatReferenceRange(result)
              const details = [
                test.hospitalName,
                raw && `報告上為 ${raw}`,
                reference && `參考 ${reference}`
              ]
                .filter(Boolean)
                .join('・')
              return (
                <RecordRowLink
                  key={test.id}
                  href={reportHref(test.id ?? '', {
                    from: 'analytes',
                    range: period,
                    item: selected
                  })}
                >
                  <p className="text-xs text-muted-foreground">{test.testDate}</p>
                  <p className="text-sm">
                    <span className="font-semibold tabular-nums">
                      {formatResultValue(test, selected)}
                    </span>{' '}
                    {result && resultUnit(result, selected)}
                  </p>
                  {details && <p className="text-xs text-muted-foreground">{details}</p>}
                </RecordRowLink>
              )
            })}
          </RecordList>
        </section>
      )}
    </div>
  )
}
