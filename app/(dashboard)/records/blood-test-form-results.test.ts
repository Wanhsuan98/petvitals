import { describe, expect, it } from 'vitest'

import { BLOOD_TEST_ANALYTES, type BloodTestResult } from '@/lib/schemas'

import {
  BLOOD_TEST_FORM_GROUPS,
  findBadInputAnalytes,
  findIncompleteAnalytes,
  findSaveBlockers,
  parseReferenceRange,
  ResultDetailsSchema,
  RESULTS_REQUIRED_MESSAGE,
  summarizeResultDetails,
  toBloodTestResults,
  toLocalDateTimeInput,
  toResultsFormValues
} from './blood-test-form-results'
import { REPORT_CONFIRMATION_REQUIRED_MESSAGE } from './blood-test-payload'

describe('BLOOD_TEST_FORM_GROUPS', () => {
  it('shows every analyte exactly once', () => {
    const shown = BLOOD_TEST_FORM_GROUPS.flatMap((group) => group.analytes)
    expect([...shown].sort()).toEqual([...BLOOD_TEST_ANALYTES].sort())
  })
})

describe('parseReferenceRange', () => {
  it('reads ranges, upper limits and lower limits', () => {
    expect(parseReferenceRange('3.1-7.5')).toEqual({ low: 3.1, high: 7.5 })
    expect(parseReferenceRange(' 0.8 – 2.4 ')).toEqual({ low: 0.8, high: 2.4 })
    expect(parseReferenceRange('<14')).toEqual({ high: 14 })
    expect(parseReferenceRange('≥ 2')).toEqual({ low: 2 })
  })

  it('keeps only the text when it cannot tell the limits', () => {
    expect(parseReferenceRange('依年齡而定')).toEqual({})
    expect(parseReferenceRange('7.5-3.1')).toEqual({})
  })
})

describe('toBloodTestResults', () => {
  it('turns blank fields into unmeasured analytes instead of zeros', () => {
    expect(toBloodTestResults({ results: { CREA: { value: 2.1 } } }, {}, [])).toEqual([
      expect.objectContaining({ analyte: 'CREA', value: 2.1, source: 'MANUAL' })
    ])
  })

  it('saves a raw-only result such as "<0.2" without a value', () => {
    const [result] = toBloodTestResults(
      { results: { SDMA: { rawValueText: ' <0.2 ', rawUnit: 'µg/dL' } } },
      {},
      []
    )
    expect(result).toMatchObject({ analyte: 'SDMA', rawValueText: '<0.2', rawUnit: 'µg/dL' })
    expect(result.value).toBeUndefined()
  })

  it('applies the shared instrument and time unless the analyte has its own', () => {
    const results = toBloodTestResults(
      {
        instrument: 'IDEXX Catalyst One',
        measuredAt: '2026-11-27T10:15',
        results: {
          CREA: { value: 2.1 },
          HCT: { value: 35, instrument: 'IDEXX ProCyte Dx', measuredAt: '2026-11-27T10:02' }
        }
      },
      {},
      []
    )
    expect(results).toMatchObject([
      {
        analyte: 'CREA',
        instrument: 'IDEXX Catalyst One',
        measuredAt: new Date('2026-11-27T10:15').toISOString()
      },
      {
        analyte: 'HCT',
        instrument: 'IDEXX ProCyte Dx',
        measuredAt: new Date('2026-11-27T10:02').toISOString()
      }
    ])
  })

  it('stores the reference range text and the limits it can read', () => {
    const [result] = toBloodTestResults(
      { results: { PHOS: { value: 4.6, referenceRangeText: '3.1-7.5' } } },
      {},
      []
    )
    expect(result).toMatchObject({
      referenceRangeText: '3.1-7.5',
      referenceLow: 3.1,
      referenceHigh: 7.5
    })
  })

  it('marks values filled by AI and not edited as AI_EXTRACTED', () => {
    const results = toBloodTestResults(
      { results: { BUN: { value: 30 }, PHOS: { value: 4.6 } } },
      { PHOS: true },
      []
    )
    expect(results.map((result) => [result.analyte, result.source])).toEqual([
      ['BUN', 'MANUAL'],
      ['PHOS', 'AI_EXTRACTED']
    ])
  })

  it('keeps the AI source while an edited test keeps the same value', () => {
    const stored: BloodTestResult = { analyte: 'PHOS', value: 4.6, source: 'AI_EXTRACTED' }
    const unchanged = toBloodTestResults({ results: { PHOS: { value: 4.6 } } }, {}, [stored])
    const edited = toBloodTestResults({ results: { PHOS: { value: 4.8 } } }, {}, [stored])
    expect(unchanged[0].source).toBe('AI_EXTRACTED')
    expect(edited[0].source).toBe('MANUAL')
  })

  it('keeps the stored time when the minute-level input did not change', () => {
    const storedAt = '2026-11-27T02:15:42.000Z'
    const stored: BloodTestResult = {
      analyte: 'CREA',
      value: 2.1,
      measuredAt: storedAt,
      source: 'MANUAL'
    }
    const [result] = toBloodTestResults(
      { results: { CREA: { value: 2.1, measuredAt: toLocalDateTimeInput(storedAt) } } },
      {},
      [stored]
    )
    expect(result.measuredAt).toBe(storedAt)
  })
})

describe('toResultsFormValues', () => {
  const base = { source: 'MANUAL' } as const

  it('moves an instrument shared by every result to the top of the form', () => {
    const form = toResultsFormValues([
      { ...base, analyte: 'CREA', value: 2.1, instrument: 'Catalyst' },
      { ...base, analyte: 'PHOS', value: 4.6, instrument: 'Catalyst' }
    ])
    expect(form.instrument).toBe('Catalyst')
    expect(form.results.CREA?.instrument).toBe('')
  })

  it('keeps instruments on each analyte when they differ, so saving changes nothing', () => {
    const stored: BloodTestResult[] = [
      { ...base, analyte: 'CREA', value: 2.1, instrument: 'Catalyst' },
      { ...base, analyte: 'HCT', value: 35 }
    ]
    const form = toResultsFormValues(stored)
    expect(form.instrument).toBe('')
    expect(toBloodTestResults(form, {}, stored).map((result) => result.instrument)).toEqual([
      'Catalyst',
      undefined
    ])
  })

  it('round-trips stored results without changing them', () => {
    // 依項目表的順序排列，與表單輸出的順序相同
    const stored: BloodTestResult[] = [
      { analyte: 'SDMA', rawValueText: '<0.2', source: 'MANUAL' },
      {
        analyte: 'PHOS',
        value: 4.6,
        rawValueText: '4.6',
        rawUnit: 'mg/dL',
        referenceRangeText: '3.1-7.5',
        referenceLow: 3.1,
        referenceHigh: 7.5,
        measuredAt: '2026-11-27T02:15:00.000Z',
        instrument: 'IDEXX Catalyst One',
        source: 'AI_EXTRACTED'
      }
    ]
    expect(toBloodTestResults(toResultsFormValues(stored), {}, stored)).toEqual(
      stored.map((result) => ({
        rawUnit: undefined,
        referenceRangeText: undefined,
        referenceLow: undefined,
        referenceHigh: undefined,
        measuredAt: undefined,
        instrument: undefined,
        value: undefined,
        rawValueText: undefined,
        ...result
      }))
    )
  })
})

describe('findIncompleteAnalytes', () => {
  it('finds analytes with report details but no value or raw text', () => {
    expect(
      findIncompleteAnalytes({
        instrument: 'Catalyst',
        results: {
          K: { rawUnit: 'mmol/L' },
          NA: { value: 152 },
          CL: { rawValueText: '' }
        }
      })
    ).toEqual(['K'])
  })
})

describe('findBadInputAnalytes', () => {
  function makeForm(badInputs: Record<string, boolean>) {
    return {
      elements: {
        namedItem: (name: string) =>
          name in badInputs ? { validity: { badInput: badInputs[name] } } : null
      }
    }
  }

  it('finds number fields whose text is not a number, even though their value reads as blank', () => {
    expect(
      findBadInputAnalytes(makeForm({ 'results.BUN.value': false, 'results.PHOS.value': true }))
    ).toEqual(['PHOS'])
  })

  it('ignores fields that are missing or have no validity state', () => {
    const form = {
      elements: { namedItem: (name: string) => (name === 'results.BUN.value' ? {} : null) }
    }
    expect(findBadInputAnalytes(form)).toEqual([])
  })
})

describe('findSaveBlockers', () => {
  it('requires at least one result', () => {
    expect(
      findSaveBlockers({ resultCount: 0, hasAiFilledValues: false, hasConfirmedReport: false })
    ).toEqual([{ field: 'root', message: RESULTS_REQUIRED_MESSAGE }])
  })

  it('requires confirmation only when AI-filled values remain', () => {
    expect(
      findSaveBlockers({ resultCount: 2, hasAiFilledValues: true, hasConfirmedReport: false })
    ).toEqual([{ field: 'hasConfirmedReport', message: REPORT_CONFIRMATION_REQUIRED_MESSAGE }])
    expect(
      findSaveBlockers({ resultCount: 2, hasAiFilledValues: true, hasConfirmedReport: true })
    ).toEqual([])
    expect(
      findSaveBlockers({ resultCount: 2, hasAiFilledValues: false, hasConfirmedReport: false })
    ).toEqual([])
  })
})

describe('summarizeResultDetails', () => {
  it('lists the filled report details on one line', () => {
    expect(
      summarizeResultDetails({
        rawValueText: '<0.2',
        rawUnit: 'µg/dL',
        referenceRangeText: '0-14',
        instrument: '',
        measuredAt: '2026-11-27T10:15'
      })
    ).toBe('<0.2 · µg/dL · 參考 0-14 · 2026-11-27 10:15')
  })

  it('returns nothing when no report details are filled', () => {
    expect(summarizeResultDetails({ rawValueText: ' ', rawUnit: '' })).toBeUndefined()
  })
})

describe('ResultDetailsSchema', () => {
  const blank = {
    rawValueText: '',
    rawUnit: '',
    referenceRangeText: '',
    instrument: '',
    measuredAt: ''
  }

  it('accepts blank details and trims text', () => {
    expect(ResultDetailsSchema.parse({ ...blank, rawUnit: ' mg/dL ' }).rawUnit).toBe('mg/dL')
  })

  it('rejects text longer than the data contract allows and malformed times', () => {
    expect(ResultDetailsSchema.safeParse({ ...blank, rawValueText: 'x'.repeat(31) }).success).toBe(
      false
    )
    expect(ResultDetailsSchema.safeParse({ ...blank, measuredAt: '2026-11-27' }).success).toBe(
      false
    )
  })
})
