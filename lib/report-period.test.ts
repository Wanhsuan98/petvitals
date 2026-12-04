import { describe, expect, it } from 'vitest'

import {
  DEFAULT_REPORT_PERIOD,
  parseReportPeriod,
  REPORT_TABLE_LIMIT,
  selectReportTableRows
} from './report-period'

describe('parseReportPeriod', () => {
  it('accepts the three report periods', () => {
    expect(parseReportPeriod('6m')).toBe('6m')
    expect(parseReportPeriod('1y')).toBe('1y')
    expect(parseReportPeriod('all')).toBe('all')
  })

  it('falls back to one year for missing, repeated or unsupported values', () => {
    expect(DEFAULT_REPORT_PERIOD).toBe('1y')
    expect(parseReportPeriod(undefined)).toBe('1y')
    expect(parseReportPeriod(null)).toBe('1y')
    // 紀錄頁有近 3 個月，報告沒有
    expect(parseReportPeriod('3m')).toBe('1y')
    expect(parseReportPeriod(['6m', 'all'])).toBe('1y')
    expect(parseReportPeriod('constructor')).toBe('1y')
  })
})

describe('selectReportTableRows', () => {
  const tests = Array.from({ length: 25 }, (_, index) => index + 1)

  it('keeps only the latest rows, still oldest first, outside "all"', () => {
    const { rows, omittedCount } = selectReportTableRows(tests, '1y')
    expect(rows).toHaveLength(REPORT_TABLE_LIMIT)
    expect(rows[0]).toBe(16)
    expect(rows.at(-1)).toBe(25)
    expect(omittedCount).toBe(15)
  })

  it('lists everything for "all" or when within the limit', () => {
    expect(selectReportTableRows(tests, 'all')).toEqual({ rows: tests, omittedCount: 0 })
    expect(selectReportTableRows(tests.slice(0, 10), '6m')).toEqual({
      rows: tests.slice(0, 10),
      omittedCount: 0
    })
  })
})
