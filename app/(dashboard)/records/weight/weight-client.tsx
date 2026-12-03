'use client'

import { useMemo } from 'react'

import { Card, CardContent } from '@/components/ui/card'
import {
  addSevenDayFluidAverage,
  groupDailyCareLogsByDate,
  groupDailyPointsByWeek
} from '@/lib/clinical'
import { isOnOrAfter } from '@/lib/records-period'
import type { DailyCareLog } from '@/lib/schemas'

import { EmptyPeriod, PeriodFilter, useRecordsPeriod } from '../records-period'
import { WeightFluidChart } from '../trend-charts'

export function WeightClient({
  dailyCareLogs,
  serverToday
}: {
  dailyCareLogs: DailyCareLog[]
  serverToday: string
}) {
  const { period, periodStart, changePeriod } = useRecordsPeriod(serverToday)
  const dailyPoints = useMemo(() => groupDailyCareLogsByDate(dailyCareLogs), [dailyCareLogs])

  // 近 3／6 個月每天一個點（輸液畫 7 天平均），近 1 年／全部改成每週一個點。
  // 7 天平均要先用全部資料算再篩選，區間開頭幾天才不會只平均到區間內的資料
  const isWeekly = period === '1y' || period === 'all'
  const trend = useMemo(() => {
    if (isWeekly) {
      return groupDailyPointsByWeek(
        dailyPoints.filter((point) => isOnOrAfter(point.date, periodStart))
      )
    }
    return addSevenDayFluidAverage(dailyPoints).filter((point) =>
      isOnOrAfter(point.date, periodStart)
    )
  }, [dailyPoints, periodStart, isWeekly])

  return (
    <div className="space-y-4">
      <PeriodFilter period={period} onChange={changePeriod} />
      <Card>
        <CardContent>
          {trend.length > 0 ? (
            <WeightFluidChart points={trend} isWeekly={isWeekly} />
          ) : dailyPoints.length > 0 ? (
            <EmptyPeriod label="照護紀錄" period={period} onShowAll={() => changePeriod('all')} />
          ) : (
            <p className="text-sm text-muted-foreground">
              尚無照護紀錄，到「打卡」頁記錄體重與輸液量後這裡會出現趨勢圖。
            </p>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">今天的照護紀錄可以在「打卡」頁修改。</p>
    </div>
  )
}
