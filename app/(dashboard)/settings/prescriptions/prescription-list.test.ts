import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { Prescription } from '@/lib/schemas'

import { PrescriptionList } from './prescription-list'

// 伺服器渲染（還沒取得裝置日期）時以伺服器的台北日期分組
const SERVER_TODAY = '2026-12-04'

function makeItem(id: number, overrides: Partial<Prescription> = {}): Prescription {
  return {
    id: `00000000-0000-4000-b000-${String(id).padStart(12, '0')}`,
    petId: '00000000-0000-4000-8000-000000000002',
    name: `項目${id}`,
    kind: 'MEDICATION',
    ...overrides
  }
}

function render(prescriptions: Prescription[]) {
  return renderToStaticMarkup(
    createElement(PrescriptionList, { prescriptions, serverToday: SERVER_TODAY })
  )
}

describe('PrescriptionList', () => {
  it('shows an empty state with a link to add the first item', () => {
    const html = render([])
    expect(html).toContain('還沒有記錄任何醫囑或用藥')
    expect(html).toContain('href="/settings/prescriptions/new"')
  })

  it('separates items in use from stopped ones and links each to its edit page', () => {
    const html = render([
      makeItem(1, { dosage: '每天 2 次', startDate: '2026-11-01', kind: 'PRESCRIPTION_DIET' }),
      makeItem(2, { startDate: '2026-12-10' }),
      makeItem(3, { endDate: '2026-11-30' })
    ])
    expect(html).toContain('使用中（2）')
    expect(html).toContain('已停用（1）')
    expect(html).toContain('尚未開始')
    expect(html).toContain('處方飼料')
    expect(html).toContain('每天 2 次')
    expect(html).toContain(
      'href="/settings/prescriptions/00000000-0000-4000-b000-000000000003/edit"'
    )
    // 已停用排在使用中之後
    expect(html.indexOf('項目3')).toBeGreaterThan(html.indexOf('已停用'))
    expect(html).toContain('App 不會檢查劑量')
  })

  it('says nothing is in use when everything is stopped', () => {
    const html = render([makeItem(1, { endDate: '2026-01-01' })])
    expect(html).toContain('目前沒有使用中的項目')
  })
})
