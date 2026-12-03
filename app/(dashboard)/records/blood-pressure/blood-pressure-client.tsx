'use client'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { describeBloodPressureReading } from '@/lib/blood-pressure'
import { isOnOrAfter } from '@/lib/records-period'
import type { BloodPressureReading } from '@/lib/schemas'
import { RecordList, RecordRowLink } from '@/components/record-list'

import {
  EmptyPeriod,
  formatLocalDateTime,
  localDateOf,
  PeriodFilter,
  useRecordsPeriod
} from '../records-period'
import { BloodPressureChart } from '../trend-charts'

// 血壓詳細頁：趨勢圖與所有量測。點一筆進編輯頁，刪除也在編輯頁（ADR-012）
export function BloodPressureClient({
  readings,
  serverToday
}: {
  readings: BloodPressureReading[]
  serverToday: string
}) {
  const { period, periodStart, changePeriod, isLocalReady } = useRecordsPeriod(serverToday)
  // 依裝置本地日期篩選（讀取時已依測量時間由新到舊排列）
  const periodReadings = readings.filter((reading) =>
    isOnOrAfter(localDateOf(reading.measuredAt, isLocalReady), periodStart)
  )

  return (
    <div className="space-y-4">
      <PeriodFilter period={period} onChange={changePeriod} />

      {readings.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          尚無血壓紀錄。獸醫幫貓量完血壓後，點右上角「新增血壓」把收縮壓記下來。
        </p>
      ) : periodReadings.length === 0 ? (
        <EmptyPeriod label="血壓紀錄" period={period} onShowAll={() => changePeriod('all')} />
      ) : (
        <>
          <Card>
            <CardContent>
              <BloodPressureChart readings={periodReadings} />
            </CardContent>
          </Card>
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              所有量測（點選可編輯或刪除）
            </h2>
            <RecordList>
              {periodReadings.map((reading) => {
                const when = formatLocalDateTime(reading.measuredAt, isLocalReady)
                const details = [describeBloodPressureReading(reading), reading.notes]
                  .filter(Boolean)
                  .join('・')
                return (
                  <RecordRowLink
                    key={reading.id}
                    href={`/records/blood-pressure/${reading.id}/edit?range=${period}`}
                  >
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="font-semibold tabular-nums">
                        {reading.systolicMmHg} mmHg
                      </span>
                      <span className="text-xs text-muted-foreground">{when}</span>
                      {reading.isTreating && <Badge variant="secondary">治療中</Badge>}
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
