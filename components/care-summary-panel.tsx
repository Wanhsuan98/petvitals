'use client'

import { ShieldCheck, Sparkles } from 'lucide-react'
import { useId, useState, useTransition } from 'react'

import { Button } from '@/components/ui/button'
import {
  generateCareSummaryAction,
  type CareSummaryActionState
} from '@/app/(dashboard)/care-summary-actions'
import type { SavedCareSummary } from '@/lib/data/care-summaries'
import { AI_HEALTH_NOTICE, AI_SUMMARY_CONSENT_ITEMS, CARE_SUMMARY_ANCHOR } from '@/lib/constants'
import { useLocalTime } from '@/lib/use-local-time'
import { useOnlineStatus } from '@/lib/use-online-status'
import { toLocalDateString, toTaipeiDateString } from '@/lib/utils'

// AI 回診前整理（ADR-010、ADR-018、ADR-019）：回診報告上半部的「可以問獸醫的問題」、產生與列印選項。
// 首頁只有入口連結（care-summary-link.tsx），讀的是同一份保存的摘要

// 同一裝置只需要同意一次；說明內容有實質改變時把版本號加一，讓使用者重新看過
const CONSENT_STORAGE_KEY = 'petvitals:ai-summary-consent:v1'

function readConsent(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_STORAGE_KEY) === '1'
  } catch {
    // 私密瀏覽等情況讀不到 localStorage：當作沒同意過，每次都顯示說明
    return false
  }
}

function saveConsent(): void {
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, '1')
  } catch {
    // 存不了也沒關係，下次再顯示一次說明
  }
}

// 網路中斷時 Server Action 會直接 reject，這裡轉成畫面上的錯誤訊息
async function generateWithFallback(
  prevState: CareSummaryActionState
): Promise<CareSummaryActionState> {
  if (!navigator.onLine) {
    return { ...prevState, status: 'error', message: '目前沒有網路連線，連線後才能產生摘要' }
  }
  try {
    return await generateCareSummaryAction()
  } catch (error) {
    console.error('[ai] 摘要請求失敗', error instanceof Error ? error.message : error)
    return { ...prevState, status: 'error', message: '連線中斷，摘要沒有產生，請再試一次' }
  }
}

// 產生時間：取得裝置時間後顯示本地日期與時間；伺服器渲染時只顯示台北日期，避免 hydration 不一致
function useGeneratedAtLabel(generatedAt: string | undefined): string {
  const localTime = useLocalTime()
  if (!generatedAt) return ''
  const date = new Date(generatedAt)
  if (localTime === null) return toTaipeiDateString(date)
  const time = date.toLocaleTimeString('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
  return `${toLocalDateString(date)} ${time}`
}

type CareSummary = SavedCareSummary['summary']

// 近期變化、系統提示回顧與資料說明。螢幕上收在「看完整整理」裡，列印時直接展開
function CareSummaryDetails({ summary }: { summary: CareSummary }) {
  return (
    <>
      {summary.recentChanges.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-medium text-muted-foreground">近期變化</h4>
          <ul className="list-disc space-y-1 pl-5">
            {summary.recentChanges.map((change, index) => (
              <li key={index}>{change.text}</li>
            ))}
          </ul>
        </div>
      )}
      {summary.systemAlerts.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-xs font-medium text-muted-foreground">系統提示回顧</h4>
          <ul className="list-disc space-y-1 pl-5">
            {summary.systemAlerts.map((alert, index) => (
              <li key={index}>{alert.text}</li>
            ))}
          </ul>
        </div>
      )}
      {summary.dataNote && (
        <p className="text-xs text-muted-foreground">資料說明：{summary.dataNote}</p>
      )}
    </>
  )
}

function QuestionList({ questions }: { questions: readonly string[] }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5">
      {questions.map((question, index) => (
        <li key={index}>{question}</li>
      ))}
    </ol>
  )
}

function AiBadge() {
  return (
    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
      AI 整理・僅供參考
    </span>
  )
}

// 螢幕上的 AI 整理（回診報告上半部，不列印）：以「可以問獸醫的問題」為主，
// 完整整理收在「看完整整理」。保存的摘要與列印選項由報告頁持有，列印內容是 CareSummaryPrintContent
export function CareSummaryPanel({
  saved,
  onSaved,
  initialRemaining,
  isStale,
  isIncludedInPrint,
  onIncludedInPrintChange
}: {
  saved: SavedCareSummary | null
  onSaved: (saved: SavedCareSummary) => void
  initialRemaining: number | undefined
  // 摘要產生之後有新增的紀錄
  isStale: boolean
  isIncludedInPrint: boolean
  onIncludedInPrintChange: (isIncluded: boolean) => void
}) {
  const isOnline = useOnlineStatus()
  const consentCheckboxId = useId()
  const printCheckboxId = useId()
  const headingId = useId()
  const [state, setState] = useState<CareSummaryActionState>({ status: 'idle' })
  const [hasNewRecords, setHasNewRecords] = useState(isStale)
  const [isPending, startTransition] = useTransition()
  const [isConsentOpen, setIsConsentOpen] = useState(false)
  const [isConsentChecked, setIsConsentChecked] = useState(false)
  const generatedAtLabel = useGeneratedAtLabel(saved?.generatedAt)

  const remaining = state.remaining ?? initialRemaining
  const isLimitReached = remaining === 0

  function generate() {
    startTransition(async () => {
      const result = await generateWithFallback(state)
      // await 之後的狀態更新要再包一次 transition（React 19 的 async transition 規則）
      startTransition(() => {
        setState(result)
        if (result.status === 'success' && result.saved) {
          onSaved(result.saved)
          setHasNewRecords(false)
        }
      })
    })
  }

  function requestGenerate() {
    if (!readConsent()) {
      setIsConsentOpen(true)
      return
    }
    generate()
  }

  function acceptConsent() {
    saveConsent()
    setIsConsentOpen(false)
    generate()
  }

  const summary = saved?.summary
  const errorMessage = state.status === 'error' ? state.message : undefined

  return (
    <section
      id={CARE_SUMMARY_ANCHOR}
      aria-labelledby={headingId}
      // scroll-mt：從首頁的入口跳過來時，標題不會貼在畫面最上緣
      className="scroll-mt-4 space-y-3 rounded-2xl border bg-card p-4 print:hidden"
    >
      <div className="space-y-1">
        <h3 id={headingId} className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          可以問獸醫的問題
          <AiBadge />
        </h3>
        {saved && (
          <p className="text-xs text-muted-foreground">
            {generatedAtLabel} 產生・涵蓋 {saved.periodStart} ～ {saved.periodEnd}
          </p>
        )}
      </div>

      {!summary && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          用 AI 把近 6
          個月的照護紀錄、血檢與用藥整理成重點，列出回診時可以問獸醫師的問題。不會診斷，也不給治療建議。
        </p>
      )}

      {summary && (
        <div className="space-y-3 text-sm leading-relaxed">
          <QuestionList questions={summary.questionsForVet} />
          <details className="group rounded-xl bg-muted/40 px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-primary">
              看完整整理（近期變化）
            </summary>
            <div className="mt-2 space-y-3">
              <CareSummaryDetails summary={summary} />
            </div>
          </details>
        </div>
      )}

      {/* 提供個別化健康資訊的區塊，提示文字放在同一個畫面、緊接在內容下方、按鈕之前（ADR-010 第 4 點） */}
      {summary && (
        <p className="rounded-xl bg-secondary/60 p-3 text-xs leading-relaxed text-secondary-foreground">
          {AI_HEALTH_NOTICE}
        </p>
      )}

      {summary && hasNewRecords && (
        <p className="text-xs text-muted-foreground">這份整理產生後有新增的紀錄，可以重新整理。</p>
      )}

      {isConsentOpen && (
        <div className="space-y-3 rounded-xl bg-secondary/80 p-3 text-xs leading-relaxed text-secondary-foreground">
          <div className="flex items-center gap-2 font-medium">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            產生前請先了解
          </div>
          <ul className="list-disc space-y-1 pl-5">
            {AI_SUMMARY_CONSENT_ITEMS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <input
              id={consentCheckboxId}
              type="checkbox"
              className="size-4"
              checked={isConsentChecked}
              onChange={(event) => setIsConsentChecked(event.target.checked)}
            />
            <label htmlFor={consentCheckboxId}>我了解</label>
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={!isConsentChecked} onClick={acceptConsent}>
              開始整理
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setIsConsentOpen(false)}>
              取消
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          variant={summary ? 'outline' : 'default'}
          disabled={isPending || !isOnline || isLimitReached || isConsentOpen}
          onClick={requestGenerate}
        >
          <Sparkles className="size-4" aria-hidden="true" />
          {isPending ? '整理中…' : summary ? '重新整理' : '產生回診前整理'}
        </Button>
        {remaining !== undefined && (
          <p className="text-xs text-muted-foreground">
            {isLimitReached ? '今天的整理次數已用完' : `今天還可以整理 ${remaining} 次`}
          </p>
        )}
        {summary && (
          <div className="flex items-center gap-2 text-xs">
            <input
              id={printCheckboxId}
              type="checkbox"
              className="size-4"
              checked={isIncludedInPrint}
              onChange={(event) => onIncludedInPrintChange(event.target.checked)}
            />
            <label htmlFor={printCheckboxId}>列印時附上 AI 整理（印在最後一頁）</label>
          </div>
        )}
      </div>

      <div aria-live="polite" className="space-y-1">
        {isPending && (
          <p className="text-xs text-muted-foreground">正在整理近 6 個月的紀錄，大約需要半分鐘。</p>
        )}
        {!isOnline && (
          <p className="text-xs text-muted-foreground">目前沒有網路連線，連線後才能產生摘要。</p>
        )}
        {errorMessage && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage}
          </p>
        )}
        {state.status === 'success' && state.message && (
          <p className="text-sm text-destructive">{state.message}</p>
        )}
      </div>
    </section>
  )
}

// 列印用的 AI 整理：勾選「列印時附上」才會出現，只在列印時顯示，印在最後一頁。
// 和螢幕不同，近期變化直接展開（紙上沒辦法點開）
export function CareSummaryPrintContent({ saved }: { saved: SavedCareSummary }) {
  return (
    <section className="hidden space-y-2 text-sm leading-relaxed print:block print:break-before-page">
      <h2 className="flex items-center gap-1.5 text-base font-semibold">
        AI 回診前整理
        <AiBadge />
      </h2>
      <p className="text-xs text-muted-foreground">
        {toTaipeiDateString(new Date(saved.generatedAt))} 產生・涵蓋 {saved.periodStart} ～{' '}
        {saved.periodEnd}
      </p>
      <div className="space-y-1">
        <h3 className="text-xs font-medium text-muted-foreground">可以問獸醫的問題</h3>
        <QuestionList questions={saved.summary.questionsForVet} />
      </div>
      <CareSummaryDetails summary={saved.summary} />
      <p className="text-xs leading-relaxed">{AI_HEALTH_NOTICE}</p>
    </section>
  )
}
