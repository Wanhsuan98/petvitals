'use client'

import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { describeBloodPressureReading } from '@/lib/blood-pressure'
import { summarizeBloodPressureSubstage } from '@/lib/iris-substage'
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
import { BloodPressureSubstagePanel } from '../substage-panels'
import { BloodPressureChart, BloodPressureLegend } from '../trend-charts'

// 血壓詳細頁：子分期參考、趨勢圖與所有量測。點一筆進編輯頁，刪除也在編輯頁（ADR-012）。
// 子分期參考看全部資料，不受時間篩選影響（和分期提示一致）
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
  const substage = summarizeBloodPressureSubstage(
    readings.map((reading) => ({ ...reading, date: localDateOf(reading.measuredAt, isLocalReady) }))
  )
  // 圖表可以只看醫院量（使用者決定，2026-12-03）；清單仍列出全部
  const [isClinicOnly, setIsClinicOnly] = useState(false)
  const hasHome = periodReadings.some((reading) => reading.setting === 'HOME')
  const hasClinic = periodReadings.some((reading) => reading.setting === 'CLINIC')
  // 切換鈕只在兩種都有時出現；換時間範圍後若只剩一種，就照全部畫，避免圖被篩成空的卻沒有切換鈕可以改回
  const isShowingClinicOnly = isClinicOnly && hasHome && hasClinic
  const chartReadings = isShowingClinicOnly
    ? periodReadings.filter((reading) => reading.setting === 'CLINIC')
    : periodReadings

  return (
    <div className="space-y-4">
      {readings.length > 0 && <BloodPressureSubstagePanel summary={substage} />}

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
            <CardContent className="space-y-3">
              {hasHome && hasClinic && (
                <div role="group" aria-label="圖表顯示" className="flex gap-2">
                  <Button
                    size="sm"
                    variant={isClinicOnly ? 'outline' : 'default'}
                    aria-pressed={!isClinicOnly}
                    onClick={() => setIsClinicOnly(false)}
                  >
                    全部
                  </Button>
                  <Button
                    size="sm"
                    variant={isClinicOnly ? 'default' : 'outline'}
                    aria-pressed={isClinicOnly}
                    onClick={() => setIsClinicOnly(true)}
                  >
                    只看醫院量
                  </Button>
                </div>
              )}
              <BloodPressureChart readings={chartReadings} />
              <BloodPressureLegend hasHome={hasHome && !isShowingClinicOnly} />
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
