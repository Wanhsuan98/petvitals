import { CheckCircle2 } from 'lucide-react'

import type { VisitHighlight, VisitHighlights } from '@/lib/visit-highlights'

function HighlightChip({ highlight }: { highlight: VisitHighlight }) {
  // 血壓與尿蛋白沿用子分期色帶（和紀錄頁的標籤一致），其他項目依輕重用紅色或黃色
  if (highlight.chipRgb) {
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold text-foreground"
        style={{ backgroundColor: `rgba(${highlight.chipRgb}, 0.3)` }}
      >
        {highlight.chip}
      </span>
    )
  }
  return (
    <span
      className={
        highlight.tone === 'alert'
          ? 'inline-flex shrink-0 items-center rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive'
          : 'inline-flex shrink-0 items-center rounded-full bg-[rgba(235,200,80,0.3)] px-2 py-0.5 text-xs font-semibold text-foreground'
      }
    >
      {highlight.chip}
    </span>
  )
}

// 回診報告上半部「需要留意」（ADR-019）：App 依規則整理，不是 AI，也不是診斷
export function VisitHighlightsCard({ highlights }: { highlights: VisitHighlights }) {
  const { attention, normal, missing } = highlights
  return (
    <section
      aria-labelledby="visit-highlights-heading"
      className="space-y-3 rounded-2xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h3 id="visit-highlights-heading" className="text-sm font-semibold">
          需要留意
        </h3>
        <span className="text-xs text-muted-foreground">App 依規則整理，不是診斷</span>
      </div>

      {attention.length === 0 ? (
        <p className="text-sm text-muted-foreground">目前沒有需要特別留意的項目。</p>
      ) : (
        <ul className="divide-y">
          {attention.map((highlight) => (
            <li key={highlight.key} className="space-y-1 py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold">{highlight.title}</p>
                <HighlightChip highlight={highlight} />
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">{highlight.detail}</p>
              <p className="text-sm leading-relaxed">{highlight.explanation}</p>
            </li>
          ))}
        </ul>
      )}

      {normal.length > 0 && (
        <ul className="space-y-1 border-t pt-3 text-sm">
          {normal.map((item) => (
            <li key={item.title} className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                <span className="font-medium">{item.title}</span>
                <span className="text-muted-foreground">　{item.text}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {missing.length > 0 && (
        <p className="text-xs text-muted-foreground">尚無紀錄：{missing.join('、')}</p>
      )}
    </section>
  )
}
