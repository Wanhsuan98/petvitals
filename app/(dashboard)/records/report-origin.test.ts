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

  it('keeps the selected analyte when coming from the other analytes page', () => {
    const context = parseReportContext({ from: 'analytes', range: '1y', item: 'K' })
    expect(reportHref(ID, context)).toBe(`/records/${ID}?from=analytes&range=1y&item=K`)
    expect(reportBackHref(context)).toBe('/records/analytes?range=1y&item=K')
    // 不在選單裡的項目（例如肌酸酐）不帶回去
    expect(reportBackHref(parseReportContext({ from: 'analytes', item: 'CREA' }))).toBe(
      '/records/analytes?range=6m'
    )
    // 其他來源不帶項目
    expect(reportBackHref(parseReportContext({ from: 'kidney', range: '1y', item: 'K' }))).toBe(
      '/records/kidney?range=1y'
    )
  })
})
