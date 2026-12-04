import { describe, expect, it } from 'vitest'

import {
  findLatestResult,
  formatReferenceRange,
  formatReportedRaw,
  formatResultValue,
  getResultValue,
  resultUnit,
  toAnalyteSeries
} from './blood-test-results'
import type { BloodTest } from './schemas'

function makeTest(
  id: string,
  testDate: string,
  results: BloodTest['results'],
  createdAt = `${testDate}T00:00:00.000Z`
): BloodTest {
  return { id, petId: '00000000-0000-4000-8000-000000000002', testDate, results, createdAt }
}

const phos = (value: number): BloodTest['results'][number] => ({
  analyte: 'PHOS',
  value,
  source: 'MANUAL'
})
const crea = (value: number): BloodTest['results'][number] => ({
  analyte: 'CREA',
  value,
  source: 'MANUAL'
})

describe('findLatestResult', () => {
  it('skips newer tests that did not measure the analyte', () => {
    const tests = [
      makeTest('a', '2026-09-01', [phos(5.1), crea(2.0)]),
      makeTest('b', '2026-10-01', [crea(2.2)])
    ]
    const latest = findLatestResult(tests, 'PHOS')
    expect(latest?.value).toBe(5.1)
    expect(latest?.test.id).toBe('a')
  })

  it('does not depend on the input order and prefers the later-created test on the same day', () => {
    const morning = makeTest('m', '2026-10-01', [phos(4.0)], '2026-10-01T01:00:00.000Z')
    const evening = makeTest('e', '2026-10-01', [phos(4.8)], '2026-10-01T10:00:00.000Z')
    expect(findLatestResult([evening, morning], 'PHOS')?.test.id).toBe('e')
    expect(findLatestResult([morning, evening], 'PHOS')?.test.id).toBe('e')
  })

  it('ignores raw-only results that have no numeric value', () => {
    const tests = [
      makeTest('a', '2026-09-01', [{ analyte: 'SDMA', value: 14, source: 'MANUAL' }]),
      makeTest('b', '2026-10-01', [{ analyte: 'SDMA', rawValueText: '<0.2', source: 'MANUAL' }])
    ]
    expect(findLatestResult(tests, 'SDMA')?.test.id).toBe('a')
  })

  it('returns undefined when the analyte was never measured', () => {
    expect(findLatestResult([makeTest('a', '2026-09-01', [crea(2.0)])], 'PHOS')).toBeUndefined()
  })
})

describe('formatResultValue', () => {
  const test = makeTest('a', '2026-09-01', [
    crea(2.1),
    { analyte: 'SDMA', rawValueText: '<0.2', source: 'MANUAL' }
  ])

  it('shows 未測 for an analyte without a row', () => {
    expect(formatResultValue(test, 'PHOS')).toBe('未測')
  })

  it('shows the raw text when there is no numeric value', () => {
    expect(formatResultValue(test, 'SDMA')).toBe('<0.2')
    expect(getResultValue(test, 'SDMA')).toBeUndefined()
  })

  it('shows the numeric value otherwise', () => {
    expect(formatResultValue(test, 'CREA')).toBe('2.1')
  })
})

describe('toAnalyteSeries', () => {
  it('leaves out tests without the analyte instead of plotting 0', () => {
    const tests = [
      makeTest('a', '2026-08-01', [phos(4.0)]),
      makeTest('b', '2026-09-01', [crea(2.0)]),
      makeTest('c', '2026-10-01', [phos(4.6)])
    ]
    expect(toAnalyteSeries(tests, 'PHOS')).toEqual([
      { x: '2026-08-01', y: 4.0 },
      { x: '2026-10-01', y: 4.6 }
    ])
  })
})

describe('units of reported raw values', () => {
  const converted = {
    analyte: 'TCA' as const,
    value: 10,
    rawValueText: '2.5',
    rawUnit: 'mmol/L',
    referenceRangeText: '2.0-2.6',
    source: 'MANUAL' as const
  }

  it('attaches the report unit to the reference range', () => {
    expect(formatReferenceRange(converted)).toBe('2.0-2.6 mmol/L')
    expect(formatReferenceRange({ ...converted, rawUnit: undefined })).toBe('2.0-2.6')
    expect(formatReferenceRange({ ...converted, referenceRangeText: undefined })).toBeUndefined()
  })

  it('shows the report wording only when it differs from the stored value', () => {
    expect(formatReportedRaw(converted, 'TCA')).toBe('2.5 mmol/L')
    expect(formatReportedRaw({ ...converted, value: 2.5, rawUnit: 'mg/dL' }, 'TCA')).toBeUndefined()
    expect(formatReportedRaw({ ...converted, value: undefined }, 'TCA')).toBeUndefined()
  })

  it('treats the same number written differently as the same value', () => {
    // 報告寫「2.0 mg/dL」、存成 2：不是換算
    expect(
      formatReportedRaw(
        { ...converted, analyte: 'CREA', value: 2, rawValueText: '2.0', rawUnit: 'mg/dL' },
        'CREA'
      )
    ).toBeUndefined()
    expect(
      formatReportedRaw(
        { ...converted, analyte: 'CREA', value: 2, rawValueText: '2.0', rawUnit: 'MG/DL' },
        'CREA'
      )
    ).toBeUndefined()
    // 只有單位、沒有寫法：看不出換算前是多少，不顯示
    expect(
      formatReportedRaw(
        { ...converted, analyte: 'BUN', value: 30, rawValueText: undefined, rawUnit: 'mg/dL' },
        'BUN'
      )
    ).toBeUndefined()
    // 寫法不是數字（例如「<0.2」）但有存數值：顯示
    expect(
      formatReportedRaw({ ...converted, rawValueText: '<0.2', rawUnit: undefined }, 'TCA')
    ).toBe('<0.2')
  })

  it('uses the standard unit for values and the report unit for raw-only results', () => {
    expect(resultUnit(converted, 'TCA')).toBe('mg/dL')
    expect(resultUnit({ ...converted, value: undefined }, 'TCA')).toBe('mmol/L')
    expect(resultUnit({ ...converted, value: undefined, rawUnit: undefined }, 'TCA')).toBe('')
  })
})
