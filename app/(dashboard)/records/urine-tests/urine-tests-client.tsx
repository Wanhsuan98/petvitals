'use client'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { summarizeProteinuriaSubstage } from '@/lib/iris-substage'
import { isOnOrAfter } from '@/lib/records-period'
import type { UrineTest } from '@/lib/schemas'
import { describeUrineTest, formatUrineResults } from '@/lib/urine-test'
import { RecordList, RecordRowLink } from '@/components/record-list'

import { EmptyPeriod, PeriodFilter, useRecordsPeriod } from '../records-period'
import { ProteinuriaSubstagePanel } from '../substage-panels'
import { UpcChart, UpcLegend } from '../trend-charts'

// 尿檢詳細頁：蛋白尿子分期參考、UPC 趨勢圖與所有尿檢。點一筆進編輯頁，刪除也在編輯頁（ADR-012）。
// 子分期參考看全部資料，不受時間篩選影響；USG 不畫圖，它不是子分期的依據（ADR-011 第 3c 步）
export function UrineTestsClient({
  tests,
  serverToday
}: {
  tests: UrineTest[]
  serverToday: string
}) {
  const { period, periodStart, changePeriod } = useRecordsPeriod(serverToday)
  // 檢驗日期是 YYYY-MM-DD，直接比對，不受時區影響
  const periodTests = tests.filter((test) => isOnOrAfter(test.testDate, periodStart))
  const substage = summarizeProteinuriaSubstage(tests)
  const periodUpcTests = periodTests.filter((test) => test.upc !== undefined)

  return (
    <div className="space-y-4">
      {tests.length > 0 && <ProteinuriaSubstagePanel summary={substage} />}

      <PeriodFilter period={period} onChange={changePeriod} />

      {tests.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          尚無尿檢紀錄。回診驗了尿比重（USG）或 UPC 後，點右上角「新增尿檢」記下來。
        </p>
      ) : periodTests.length === 0 ? (
        <EmptyPeriod label="尿檢紀錄" period={period} onShowAll={() => changePeriod('all')} />
      ) : (
        <>
          {periodUpcTests.length > 0 && (
            <Card>
              <CardContent className="space-y-3">
                <UpcChart tests={periodUpcTests} />
                <UpcLegend
                  hasInflammation={periodUpcTests.some(
                    (test) => test.inflammationSigns === 'PRESENT'
                  )}
                />
              </CardContent>
            </Card>
          )}
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              所有尿檢（點選可編輯或刪除）
            </h2>
            <RecordList>
              {periodTests.map((test) => {
                const details = [describeUrineTest(test), test.hospitalName, test.notes]
                  .filter(Boolean)
                  .join('・')
                return (
                  <RecordRowLink
                    key={test.id}
                    href={`/records/urine-tests/${test.id}/edit?range=${period}`}
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="font-semibold tabular-nums">{formatUrineResults(test)}</span>
                      <span className="text-xs text-muted-foreground">{test.testDate}</span>
                      {test.isTreating && <Badge variant="secondary">治療中</Badge>}
                    </div>
                    {details && <p className="text-xs text-muted-foreground">{details}</p>}
                  </RecordRowLink>
                )
              })}
            </RecordList>
          </section>
        </>
      )}
    </div>
  )
}
