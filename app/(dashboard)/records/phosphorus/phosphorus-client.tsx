'use client'

import { useMemo } from 'react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { getResultValue } from '@/lib/blood-test-results'
import {
  compareBloodTestsChronologically,
  evaluatePhosphorusStatus,
  isPhosphorusOutOfTarget,
  PHOSPHORUS_STATUS_LABELS
} from '@/lib/clinical'
import { isOnOrAfter } from '@/lib/records-period'
import type { BloodTest, CatProfile } from '@/lib/schemas'
import { RecordList, RecordRowLink } from '@/components/record-list'

import { formatStageNumber } from '../blood-test-summary'
import { EmptyPeriod, PeriodFilter, useRecordsPeriod } from '../records-period'
import { reportHref } from '../report-origin'
import { InstrumentLegend, PhosphorusChart, PhosphorusLimitLegend } from '../trend-charts'

const PHOSPHORUS_CHART_ANALYTES = ['PHOS'] as const

function hasPhosphorus(test: BloodTest): boolean {
  return getResultValue(test, 'PHOS') !== undefined
}

export function PhosphorusClient({
  bloodTests,
  irisStage,
  serverToday
}: {
  bloodTests: BloodTest[]
  irisStage: CatProfile['irisStage']
  serverToday: string
}) {
  const { period, periodStart, changePeriod } = useRecordsPeriod(serverToday)
  const sortedTests = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically),
    [bloodTests]
  )
  const periodTests = sortedTests.filter((test) => isOnOrAfter(test.testDate, periodStart))
  const rows = periodTests.filter(hasPhosphorus).reverse()

  return (
    <div className="space-y-4">
      <PeriodFilter period={period} onChange={changePeriod} />

      <Card>
        <CardContent className="space-y-2">
          {rows.length > 0 ? (
            <>
              <PhosphorusChart tests={periodTests} irisStage={irisStage} />
              <PhosphorusLimitLegend
                irisStage={irisStage}
                stageLabel={formatStageNumber(irisStage)}
              />
              <InstrumentLegend tests={periodTests} analytes={PHOSPHORUS_CHART_ANALYTES} />
            </>
          ) : sortedTests.some(hasPhosphorus) ? (
            <EmptyPeriod label="血磷的紀錄" period={period} onShowAll={() => changePeriod('all')} />
          ) : (
            <p className="text-sm text-muted-foreground">
              尚無血磷紀錄，點右上角「新增血檢」開始記錄。
            </p>
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">歷次數值（點選看整份報告）</h2>
          <RecordList>
            {rows.map((test) => {
              const value = getResultValue(test, 'PHOS')
              const status = value === undefined ? null : evaluatePhosphorusStatus(irisStage, value)
              return (
                <RecordRowLink
                  key={test.id}
                  href={reportHref(test.id ?? '', { from: 'phosphorus', range: period })}
                >
                  <p className="text-xs text-muted-foreground">{test.testDate}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{value} mg/dL</span>
                    {status && (
                      <Badge
                        variant={
                          isPhosphorusOutOfTarget(status.status)
                            ? 'destructive'
                            : status.status === 'INVALID'
                              ? 'outline'
                              : 'secondary'
                        }
                      >
                        {`血磷${PHOSPHORUS_STATUS_LABELS[status.status]}`}
                      </Badge>
                    )}
                  </div>
                </RecordRowLink>
              )
            })}
          </RecordList>
        </section>
      )}
    </div>
  )
}
