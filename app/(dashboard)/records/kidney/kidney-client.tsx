'use client'

import { useMemo } from 'react'

import { Card, CardContent } from '@/components/ui/card'
import { formatResultValue, getResultValue } from '@/lib/blood-test-results'
import { compareBloodTestsChronologically } from '@/lib/clinical'
import { isOnOrAfter } from '@/lib/records-period'
import type { BloodTest } from '@/lib/schemas'
import { RecordList, RecordRowLink } from '@/components/record-list'

import { EmptyPeriod, PeriodFilter, useRecordsPeriod } from '../records-period'
import { reportHref } from '../report-origin'
import { InstrumentLegend, KidneyMarkersChart, KidneyMarkersLegend } from '../trend-charts'

// 各張趨勢圖畫的項目，儀器圖例要用同一組
const KIDNEY_CHART_ANALYTES = ['CREA', 'SDMA'] as const

function hasKidneyMarker(test: BloodTest): boolean {
  return getResultValue(test, 'CREA') !== undefined || getResultValue(test, 'SDMA') !== undefined
}

export function KidneyClient({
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
  const periodTests = sortedTests.filter((test) => isOnOrAfter(test.testDate, periodStart))
  const hasPeriodMarkers = periodTests.some(hasKidneyMarker)
  // 清單由新到舊，只列這段期間有驗肌酸酐或 SDMA 的檢驗
  const rows = periodTests.filter(hasKidneyMarker).reverse()

  return (
    <div className="space-y-4">
      <PeriodFilter period={period} onChange={changePeriod} />

      <Card>
        <CardContent className="space-y-2">
          {hasPeriodMarkers ? (
            <>
              <KidneyMarkersChart tests={periodTests} />
              <KidneyMarkersLegend tests={periodTests} />
              <InstrumentLegend tests={periodTests} analytes={KIDNEY_CHART_ANALYTES} />
            </>
          ) : sortedTests.some(hasKidneyMarker) ? (
            <EmptyPeriod
              label="肌酸酐或 SDMA 的紀錄"
              period={period}
              onShowAll={() => changePeriod('all')}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              尚無肌酸酐或 SDMA 的紀錄，點右上角「新增血檢」開始記錄。
            </p>
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">歷次數值（點選看整份報告）</h2>
          <RecordList>
            {rows.map((test) => (
              <RecordRowLink
                key={test.id}
                href={reportHref(test.id ?? '', { from: 'kidney', range: period })}
              >
                <p className="text-xs text-muted-foreground">{test.testDate}</p>
                <p className="text-sm">
                  肌酸酐 <span className="font-semibold">{formatResultValue(test, 'CREA')}</span>
                  ・SDMA <span className="font-semibold">{formatResultValue(test, 'SDMA')}</span>
                </p>
              </RecordRowLink>
            ))}
          </RecordList>
        </section>
      )}
    </div>
  )
}
