import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { AI_HEALTH_NOTICE } from '@/lib/constants'
import type { SavedCareSummary } from '@/lib/data/care-summaries'

vi.mock('@/app/(dashboard)/care-summary-actions', () => ({ generateCareSummaryAction: vi.fn() }))

import { CareSummaryPanel, CareSummaryPrintContent } from './care-summary-panel'

const saved: SavedCareSummary = {
  summary: {
    recentChanges: [
      { metric: 'WEIGHT', text: '體重變化一' },
      { metric: 'WATER', text: '飲水變化二' },
      { metric: 'SUBQ_FLUID', text: '輸液變化三' },
      { metric: 'BLOOD_TEST', text: '血檢變化四' }
    ],
    systemAlerts: [{ source: 'PHOSPHORUS', text: '血磷提示' }],
    questionsForVet: ['問題一？', '問題二？'],
    dataNote: '近 6 個月有 40 天有紀錄'
  },
  periodStart: '2026-06-04',
  periodEnd: '2026-12-04',
  generatedAt: '2026-12-04T08:00:00.000Z'
}

function render(props: Partial<Parameters<typeof CareSummaryPanel>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(CareSummaryPanel, {
      saved,
      onSaved: vi.fn(),
      initialRemaining: 4,
      isStale: false,
      isIncludedInPrint: false,
      onIncludedInPrintChange: vi.fn(),
      ...props
    })
  )
}

describe('CareSummaryPanel', () => {
  it('explains what it does before anything is generated, without the notice', () => {
    const html = render({ saved: null })
    expect(html).toContain('產生回診前整理')
    expect(html).toContain('今天還可以整理 4 次')
    expect(html).not.toContain(AI_HEALTH_NOTICE)
  })

  it('leads with the questions and keeps the rest behind "看完整整理"', () => {
    const html = render()
    expect(html).toContain('可以問獸醫的問題')
    expect(html).toContain('AI 整理・僅供參考')
    expect(html).toMatch(/<ol[^>]*>.*問題一？.*問題二？.*<\/ol>.*<details/)
    expect(html).toMatch(
      /<details[^>]*>.*看完整整理.*血檢變化四.*血磷提示.*資料說明：近 6 個月有 40 天有紀錄.*<\/details>/
    )
    expect(html).toContain('列印時附上 AI 整理')
    expect(html).toContain('重新整理')
    expect(html).toContain(AI_HEALTH_NOTICE)
    // 螢幕上的卡片不列印；列印內容是 CareSummaryPrintContent
    expect(html).toMatch(/<section[^>]*print:hidden/)
  })

  it('is the target of the home link', () => {
    expect(render()).toMatch(/<section[^>]*id="ai-summary"/)
  })

  it('suggests regenerating when there are newer records, and disables at the limit', () => {
    const html = render({ isStale: true, initialRemaining: 0 })
    expect(html).toContain('這份整理產生後有新增的紀錄')
    expect(html).toContain('今天的整理次數已用完')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*重新整理/)
  })
})

describe('CareSummaryPrintContent', () => {
  it('prints everything expanded on its own last page, with the notice', () => {
    const html = renderToStaticMarkup(createElement(CareSummaryPrintContent, { saved }))
    expect(html).toMatch(/<section[^>]*hidden[^>]*print:block[^>]*print:break-before-page/)
    expect(html).not.toContain('<details')
    expect(html).toContain('問題二？')
    expect(html).toContain('血檢變化四')
    expect(html).toContain(AI_HEALTH_NOTICE)
    expect(html).not.toContain('<button')
  })
})
