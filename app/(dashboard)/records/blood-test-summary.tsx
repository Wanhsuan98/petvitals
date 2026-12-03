import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { formatResultValue } from '@/lib/blood-test-results'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  BLOOD_TEST_ANALYTES,
  type BloodTest,
  type BloodTestAnalyte,
  type CatProfile
} from '@/lib/schemas'

// 紀錄區共用的小元件與格式（ADR-012）

export function formatStageNumber(stage: CatProfile['irisStage']): string {
  return `第 ${stage.replace('STAGE_', '')} 期`
}

// 腎指標一律列出，沒驗的顯示「未測」，讓使用者分得出「沒驗」和「忘了填」；
// 其他項目只列出有驗的，避免一排「未測」
const ALWAYS_SHOWN_ANALYTES: readonly BloodTestAnalyte[] = ['BUN', 'CREA', 'PHOS']

export function summarizeBloodTest(test: BloodTest): string {
  return BLOOD_TEST_ANALYTES.filter(
    (analyte) =>
      ALWAYS_SHOWN_ANALYTES.includes(analyte) ||
      test.results.some((result) => result.analyte === analyte)
  )
    .map(
      (analyte) =>
        `${BLOOD_TEST_ANALYTE_SPECS[analyte].shortLabel} ${formatResultValue(test, analyte)}`
    )
    .join('・')
}

// 清單的一列：整列可點，右側箭頭。點擊範圍至少 56px 高，手機上好按。
// 不加 aria-label：它會取代連結內容，報讀器就只念得到日期、念不到這一列的數值；
// 每一列的內容本身都有日期，足以分辨
export function RecordRowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li className="border-b last:border-b-0">
      <Link
        href={href}
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/60"
      >
        <div className="min-w-0 flex-1 space-y-1">{children}</div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  )
}

export function RecordList({ children }: { children: ReactNode }) {
  return <ul className="overflow-hidden rounded-2xl border bg-card">{children}</ul>
}
