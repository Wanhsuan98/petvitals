'use client'

import { useMemo, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { getResultValue } from '@/lib/blood-test-results'
import {
  compareBloodTestsChronologically,
  evaluatePhosphorusStatus,
  isPhosphorusOutOfTarget,
  PHOSPHORUS_STATUS_LABELS
} from '@/lib/clinical'
import type { BloodTest, CatProfile } from '@/lib/schemas'
import { RecordList, RecordRowLink } from '@/components/record-list'

import { summarizeBloodTest } from '../blood-test-summary'

const PAGE_SIZE = 10

// 已顯示的報告依年份分組，年份標題只出現一次，每份報告只寫月日
export function groupByYear(tests: readonly BloodTest[]): { year: string; tests: BloodTest[] }[] {
  const groups: { year: string; tests: BloodTest[] }[] = []
  for (const test of tests) {
    const year = test.testDate.slice(0, 4)
    const last = groups.at(-1)
    if (last?.year === year) last.tests.push(test)
    else groups.push({ year, tests: [test] })
  }
  return groups
}

// 血檢報告清單（ADR-012）：每份報告一行，點選進報告內頁看完整內容、編輯或刪除。
// 報告不篩時間：份數不多，依年份分組加「顯示更多」就找得到
export function BloodTestsClient({
  bloodTests,
  irisStage
}: {
  bloodTests: BloodTest[]
  irisStage: CatProfile['irisStage']
}) {
  const [shownCount, setShownCount] = useState(PAGE_SIZE)
  const newestFirst = useMemo(
    () => [...bloodTests].sort(compareBloodTestsChronologically).reverse(),
    [bloodTests]
  )
  const visible = newestFirst.slice(0, shownCount)

  if (newestFirst.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        尚無血檢紀錄，點右上角「新增血檢」開始記錄，也可以拍照讓 AI 辨識報告。
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        共 {newestFirst.length} 份・點選報告查看完整內容、編輯或刪除
      </p>
      {groupByYear(visible).map((group) => (
        <section key={group.year} className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{group.year} 年</h2>
          <RecordList>
            {group.tests.map((test) => {
              const phosphorus = getResultValue(test, 'PHOS')
              const status =
                phosphorus === undefined ? null : evaluatePhosphorusStatus(irisStage, phosphorus)
              return (
                <RecordRowLink key={test.id} href={`/records/${test.id}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold">
                      {test.testDate.slice(5).replace('-', '/')}
                    </span>
                    {test.hospitalName && (
                      <span className="truncate text-xs text-muted-foreground">
                        {test.hospitalName}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">{summarizeBloodTest(test)}</p>
                  {status && isPhosphorusOutOfTarget(status.status) && (
                    <Badge variant="destructive">{`血磷${PHOSPHORUS_STATUS_LABELS[status.status]}`}</Badge>
                  )}
                </RecordRowLink>
              )
            })}
          </RecordList>
        </section>
      ))}
      {visible.length < newestFirst.length && (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => setShownCount(shownCount + PAGE_SIZE)}
        >
          顯示更多
        </Button>
      )}
    </div>
  )
}
