import { describe, expect, it } from 'vitest'

import {
  listRecordedAnalytes,
  resolveSelectedAnalyte,
  summarizeOtherAnalytes
} from './analyte-trends'
import type { BloodTest } from './schemas'

function makeTest(results: BloodTest['results'], testDate = '2026-11-01'): BloodTest {
  return {
    id: '00000000-0000-4000-8000-000000000010',
    petId: '00000000-0000-4000-8000-000000000002',
    testDate,
    results
  }
}

describe('listRecordedAnalytes', () => {
  it('lists other analytes with a numeric value, in form order', () => {
    const tests = [
      makeTest([
        { analyte: 'CREA', value: 2, source: 'MANUAL' },
        { analyte: 'K', value: 4.1, source: 'MANUAL' }
      ]),
      makeTest([
        { analyte: 'BUN', value: 30, source: 'MANUAL' },
        // 只有原始寫法、沒有數值的不算
        { analyte: 'NA', rawValueText: '>180', source: 'MANUAL' }
      ])
    ]
    expect(listRecordedAnalytes(tests)).toEqual(['BUN', 'K'])
  })
})

describe('resolveSelectedAnalyte', () => {
  it('keeps a recorded choice and falls back to the first recorded analyte', () => {
    expect(resolveSelectedAnalyte('K', ['BUN', 'K'])).toBe('K')
    expect(resolveSelectedAnalyte('HCT', ['BUN', 'K'])).toBe('BUN')
    expect(resolveSelectedAnalyte('CREA', ['BUN', 'K'])).toBe('BUN')
    expect(resolveSelectedAnalyte(null, ['K'])).toBe('K')
    expect(resolveSelectedAnalyte('K', [])).toBeNull()
  })
})

describe('summarizeOtherAnalytes', () => {
  it('previews the latest test that has other analytes', () => {
    const summary = summarizeOtherAnalytes([
      makeTest(
        [
          { analyte: 'BUN', value: 30, source: 'MANUAL' },
          { analyte: 'HCT', value: 28, source: 'MANUAL' },
          { analyte: 'K', value: 4.1, source: 'MANUAL' },
          { analyte: 'TCO2', value: 18, source: 'MANUAL' }
        ],
        '2026-11-01'
      ),
      // 較新，但只驗了腎指標：不算
      makeTest([{ analyte: 'CREA', value: 2, source: 'MANUAL' }], '2026-11-20'),
      makeTest([{ analyte: 'K', value: 3.9, source: 'MANUAL' }], '2026-10-01')
    ])
    expect(summary).toEqual({ testDate: '2026-11-01', preview: 'BUN 30・HCT 28・K 4.1', count: 4 })
  })

  it('returns null without other analytes', () => {
    expect(
      summarizeOtherAnalytes([makeTest([{ analyte: 'CREA', value: 2, source: 'MANUAL' }])])
    ).toBeNull()
  })
})
