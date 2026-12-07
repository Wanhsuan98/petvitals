'use client'

import {
  Bell,
  ChevronRight,
  Droplets,
  FileText,
  FlaskConical,
  Plus,
  Syringe,
  TriangleAlert
} from 'lucide-react'
import { useMemo } from 'react'
import Link from 'next/link'

import { Sparkline } from '@/components/sparkline'
import { Progress, ProgressLabel, ProgressValue } from '@/components/ui/progress'
import { calculateDailyProgress, checkWeightLossAlert, getDailyCareStatus } from '@/lib/clinical'
import { CARE_SUMMARY_ANCHOR } from '@/lib/constants'
import type { SavedCareSummary } from '@/lib/data/care-summaries'
import { groupPrescriptions } from '@/lib/prescriptions'
import type { CatProfile, DailyCareLog, Prescription } from '@/lib/schemas'
import { useLocalTime } from '@/lib/use-local-time'
import { cn, formatDateWithWeekday, toLocalDateString } from '@/lib/utils'

import { CareSummaryLink } from './care-summary-link'
import { CurrentPrescriptionsCard } from './current-prescriptions-card'
import { formatWeightChange, summarizeRecentWeight, WEIGHT_TREND_WINDOW_DAYS } from './home-summary'
import { QuickActionCard } from './quick-action-card'
import { formatShortDate } from './records/records-summary'

function getGreeting(localTime: number | null): string {
  if (localTime === null) return '你好'
  const hour = new Date(localTime).getHours()
  if (hour < 5) return '夜深了'
  if (hour < 12) return '早安'
  if (hour < 18) return '午安'
  return '晚安'
}

const STATUS_LABELS = {
  NOT_STARTED: '尚未打卡',
  IN_PROGRESS: '進行中',
  COMPLETE: '✓ 今日完成'
} as const

function formatLogTime(recordedAt: string): string {
  return new Date(recordedAt).toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

// 首頁：最上面回答「今天做完了沒」，再放目前用藥（ADR-015）、體重與低頻捷徑。
// AI 回診前整理只放一列入口，在目前用藥與體重卡片之間（ADR-018）
export function DashboardHomeClient({
  catProfile,
  dailyCareLogs,
  pendingInvitationCount,
  prescriptions,
  careSummary,
  serverToday
}: {
  catProfile: CatProfile
  dailyCareLogs: DailyCareLog[]
  pendingInvitationCount: number
  prescriptions: Prescription[]
  // 最近一次的 AI 回診前整理；首頁只用產生時間與問題數做入口
  careSummary: SavedCareSummary | null
  // 伺服器端的台北日期，只用在還沒取得本地日期時的日期顯示與用藥狀態判斷
  serverToday: string
}) {
  const localTime = useLocalTime()
  const todayDate = localTime === null ? '' : toLocalDateString(new Date(localTime))
  const todayLogs = useMemo(
    () =>
      dailyCareLogs
        .filter((log) => log.date === todayDate)
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)),
    [dailyCareLogs, todayDate]
  )

  const progress = calculateDailyProgress(todayLogs, catProfile)
  const status = getDailyCareStatus(todayLogs.length, progress, catProfile)
  const weightAlert = useMemo(
    () => checkWeightLossAlert(dailyCareLogs, todayDate),
    [dailyCareLogs, todayDate]
  )
  const weight = useMemo(
    () => summarizeRecentWeight(dailyCareLogs, todayDate),
    [dailyCareLogs, todayDate]
  )

  // 跟 calculateDailyProgress 算百分比用的是同一組原始數值，這裡只是額外算出來顯示「80% · 120/150ml」
  const totalFluidMl = todayLogs.reduce((sum, log) => sum + log.subQFluidMl, 0)
  const totalWaterMl = todayLogs.reduce((sum, log) => sum + log.waterIntakeMl, 0)
  const fluidTargetMl = catProfile.subQFluidPrescribedMl * catProfile.subQFluidFrequencyPerDay
  const lastLog = todayLogs.at(-1)
  const displayToday = todayDate || serverToday
  // 只列使用中的項目；尚未開始的不放首頁，避免和現在給的藥混在一起
  const activePrescriptions = groupPrescriptions(prescriptions, displayToday).active

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-[22px] font-bold tracking-tight">
            {getGreeting(localTime)}，{catProfile.name} 今天還好嗎？
          </h1>
          {/* 還沒取得本地日期時保留一行高度，避免載入後版面往下跳 */}
          <p className="mt-1 min-h-5 text-sm text-muted-foreground">
            {todayDate && formatDateWithWeekday(todayDate)}
          </p>
        </div>
        <Link
          href="/notifications"
          aria-label={`通知中心，${pendingInvitationCount} 則待處理邀請`}
          className="relative flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Bell className="size-5" aria-hidden="true" />
          {pendingInvitationCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 min-w-5 rounded-full bg-primary px-1 text-center text-xs leading-5 font-semibold text-primary-foreground"
            >
              {pendingInvitationCount > 99 ? '99+' : pendingInvitationCount}
            </span>
          )}
        </Link>
      </div>

      <section
        aria-labelledby="today-care-title"
        className="space-y-4 rounded-[22px] bg-card p-4 pt-5 shadow-(--card-shadow)"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="today-care-title" className="font-heading text-[17px] font-bold">
            今日照護
          </h2>
          {todayDate && (
            <span
              className={cn(
                'rounded-full px-3 py-1 text-xs',
                status === 'COMPLETE'
                  ? 'bg-primary font-semibold text-primary-foreground'
                  : 'bg-secondary font-medium text-secondary-foreground'
              )}
            >
              {STATUS_LABELS[status]}
            </span>
          )}
        </div>

        {fluidTargetMl > 0 && (
          <Progress value={progress.fluidProgressPercent}>
            <div className="flex w-full items-center justify-between text-sm">
              <div className="flex items-center gap-1.5">
                <Syringe className="size-4 text-muted-foreground" aria-hidden="true" />
                <ProgressLabel>皮下輸液</ProgressLabel>
              </div>
              <strong className="font-semibold text-primary">
                <ProgressValue>{(_, value) => `${value}%`}</ProgressValue>{' '}
                <span className="font-normal text-muted-foreground">
                  · {totalFluidMl} / {fluidTargetMl} ml
                </span>
              </strong>
            </div>
          </Progress>
        )}

        <Progress value={progress.waterProgressPercent} indicatorClassName="bg-accent">
          <div className="flex w-full items-center justify-between text-sm">
            <div className="flex items-center gap-1.5">
              <Droplets className="size-4 text-muted-foreground" aria-hidden="true" />
              <ProgressLabel>飲水量</ProgressLabel>
            </div>
            <strong className="font-semibold text-accent-text">
              <ProgressValue>{(_, value) => `${value}%`}</ProgressValue>{' '}
              <span className="font-normal text-muted-foreground">
                · {totalWaterMl} / {catProfile.dailyFluidTargetMl} ml
              </span>
            </strong>
          </div>
        </Progress>

        <p className="min-h-4 text-xs text-muted-foreground">
          {todayDate &&
            (lastLog
              ? `今天打卡 ${todayLogs.length} 次・最後一次 ${formatLogTime(lastLog.recordedAt)}`
              : '今天還沒打卡')}
        </p>

        <Link
          href="/log"
          className="flex h-[50px] items-center justify-center gap-2 rounded-[14px] bg-primary text-base font-bold text-primary-foreground transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98]"
        >
          <Plus className="size-5" aria-hidden="true" />
          打卡
        </Link>
      </section>

      {weightAlert.isAlert && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive bg-destructive/10 p-4 text-sm font-medium text-destructive"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            體重在近 {WEIGHT_TREND_WINDOW_DAYS} 天內下滑了 {weightAlert.dropRate}
            %，建議留意並諮詢獸醫師。
          </span>
        </div>
      )}

      <CurrentPrescriptionsCard activePrescriptions={activePrescriptions} />

      <CareSummaryLink
        href={`/report/${catProfile.id}#${CARE_SUMMARY_ANCHOR}`}
        generatedAt={careSummary?.generatedAt}
        questionCount={careSummary?.summary.questionsForVet.length ?? 0}
      />

      <Link
        href="/records/weight?from=home"
        className="flex min-h-14 items-center gap-3 rounded-[18px] bg-card p-4 shadow-(--card-shadow) transition-colors hover:bg-secondary/50"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-semibold">體重</span>
            {weight.latest && (
              <span className="text-xs text-muted-foreground">
                {formatShortDate(weight.latest.date, displayToday)}
              </span>
            )}
          </div>
          {weight.latest ? (
            <p className="text-sm text-muted-foreground">
              <span className="text-xl font-bold text-foreground tabular-nums">
                {weight.latest.weightKg}
              </span>{' '}
              kg
              {weight.changeKg !== null && `　${formatWeightChange(weight.changeKg)}`}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">尚無體重紀錄，打卡時可以一起記錄</p>
          )}
        </div>
        <Sparkline values={weight.trend} color="var(--chart-1)" />
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>

      <div className="grid grid-cols-2 gap-2.5">
        <QuickActionCard
          href="/records/new?from=home"
          icon={FlaskConical}
          tint="terracotta"
          title="新增血檢"
        />
        <QuickActionCard
          href={`/report/${catProfile.id}`}
          icon={FileText}
          tint="gold"
          title="回診報告"
        />
      </div>
    </div>
  )
}
