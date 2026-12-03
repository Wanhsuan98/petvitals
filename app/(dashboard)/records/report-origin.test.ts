import { describe, expect, it } from 'vitest'

import { parseReportContext, reportBackHref, reportHref } from './report-origin'

const ID = '00000000-0000-4000-8000-000000000001'

describe('report origin', () => {
  it('returns to the detail page the report was opened from, keeping its period', () => {
    const context = parseReportContext({ from: 'phosphorus', range: '1y' })
    expect(reportBackHref(context)).toBe('/records/phosphorus?range=1y')
    expect(reportHref(ID, context)).toBe(`/records/${ID}?from=phosphorus&range=1y`)
  })

  it('falls back to the default period for an invalid range', () => {
    expect(reportBackHref(parseReportContext({ from: 'kidney', range: 'x' }))).toBe(
      '/records/kidney?range=6m'
    )
  })

  it('returns to the report list without an origin or with an unknown one', () => {
    for (const from of [undefined, 'toString', '/evil', ['kidney']]) {
      const context = parseReportContext({ from })
      expect(context).toBeNull()
      expect(reportBackHref(context)).toBe('/records/blood-tests')
      expect(reportHref(ID, context)).toBe(`/records/${ID}`)
    }
  })
})
