'use client'

import { useMemo } from 'react'

import { RecordList, RecordRowLink } from '@/components/record-list'
import { Card, CardContent } from '@/components/ui/card'
import type { DailyCareLog } from '@/lib/schemas'
import { useLocalTime } from '@/lib/use-local-time'
import { cn, formatDateWithWeekday, toLocalDateString } from '@/lib/utils'

import { DailyCareLogForm } from './daily-care-log-form'

function formatLogTime(recordedAt: string): string {
  return new Date(recordedAt).toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

function describeLog(log: DailyCareLog): string {
  return [
    `輸液 ${log.subQFluidMl} ml`,
    `飲水 ${log.waterIntakeMl} ml`,
    typeof log.weightKg === 'number' ? `體重 ${log.weightKg} kg` : undefined
  ]
    .filter(Boolean)
    .join('・')
}

// 打卡頁上方的今日進度：送出後不用回首頁就知道今天還差多少
function ProgressTile({
  label,
  totalMl,
  targetMl,
  className,
  barClassName
}: {
  label: string
  totalMl: number
  targetMl: number
  className: string
  barClassName: string
}) {
  const percent = targetMl > 0 ? Math.min(100, Math.round((totalMl / targetMl) * 100)) : 0
  return (
    <div className={cn('space-y-1.5 rounded-[14px] px-3 py-2.5', className)}>
      <p className="text-xs">{label}</p>
      <p className="text-sm text-foreground">
        <strong className="text-[17px] tabular-nums">{totalMl}</strong> / {targetMl} ml
      </p>
      <div
        role="progressbar"
        aria-label={`${label}進度`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full bg-background"
      >
        <div className={cn('h-full rounded-full', barClassName)} style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

export function LogForm({
  dailyCareLogs,
  prescribedSubQFluidMl,
  fluidTargetMl,
  waterTargetMl
}: {
  dailyCareLogs: DailyCareLog[]
  prescribedSubQFluidMl: number
  // 每日輸液目標（醫囑單次量 × 每日次數）與每日飲水目標，跟首頁今日照護同一組
  fluidTargetMl: number
  waterTargetMl: number
}) {
  const localTime = useLocalTime()
  const todayDate = localTime === null ? '' : toLocalDateString(new Date(localTime))
  // 新到舊：剛打完的那筆在最上面
  const todayLogs = useMemo(
    () =>
      dailyCareLogs
        .filter((log) => log.date === todayDate)
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    [dailyCareLogs, todayDate]
  )
  const totalFluidMl = todayLogs.reduce((sum, log) => sum + log.subQFluidMl, 0)
  const totalWaterMl = todayLogs.reduce((sum, log) => sum + log.waterIntakeMl, 0)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-[22px] font-bold tracking-tight">每日打卡</h1>
        {/* 還沒取得本地日期時保留一行高度，避免載入後版面往下跳 */}
        <p className="mt-1 min-h-5 text-sm text-muted-foreground">
          {todayDate && formatDateWithWeekday(todayDate)}
        </p>
      </div>

      {todayDate && (
        <div
          role="group"
          aria-label="今日進度"
          className={cn('grid gap-2.5', fluidTargetMl > 0 ? 'grid-cols-2' : 'grid-cols-1')}
        >
          {fluidTargetMl > 0 && (
            <ProgressTile
              label="今日輸液"
              totalMl={totalFluidMl}
              targetMl={fluidTargetMl}
              className="bg-secondary text-secondary-foreground"
              barClassName="bg-primary"
            />
          )}
          <ProgressTile
            label="今日飲水"
            totalMl={totalWaterMl}
            targetMl={waterTargetMl}
            className="bg-[#F5E5D8] text-[#8A4A26] dark:bg-accent/20 dark:text-accent"
            barClassName="bg-accent"
          />
        </div>
      )}

      <Card>
        <CardContent>
          <DailyCareLogForm prescribedSubQFluidMl={prescribedSubQFluidMl} />
        </CardContent>
      </Card>

      {todayLogs.length > 0 && (
        <section aria-labelledby="today-logs-title" className="space-y-2">
          <h2 id="today-logs-title" className="text-sm font-medium text-muted-foreground">
            今日已記錄 {todayLogs.length} 筆（點選可編輯或刪除）
          </h2>
          <RecordList>
            {todayLogs.map((log) => (
              <RecordRowLink key={log.id} href={`/log/${log.id}/edit`}>
                <div className="flex items-baseline gap-3">
                  <span className="w-11 shrink-0 text-sm text-muted-foreground tabular-nums">
                    {formatLogTime(log.recordedAt)}
                  </span>
                  <span className="min-w-0 text-sm">{describeLog(log)}</span>
                </div>
              </RecordRowLink>
            ))}
          </RecordList>
        </section>
      )}
    </div>
  )
}
