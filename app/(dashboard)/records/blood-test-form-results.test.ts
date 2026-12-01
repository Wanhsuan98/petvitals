import { describe, expect, it } from 'vitest'

import type { BloodTestResult } from '@/lib/schemas'

import {
  findBadInputMetrics,
  findSaveBlockers,
  RESULTS_REQUIRED_MESSAGE,
  toBloodTestResults
} from './blood-test-form-results'
import { REPORT_CONFIRMATION_REQUIRED_MESSAGE } from './blood-test-payload'

describe('toBloodTestResults', () => {
  it('turns blank fields into unmeasured analytes instead of zeros', () => {
    expect(toBloodTestResults({ creatinine: 2.1 }, {}, [])).toEqual([
      { analyte: 'CREA', value: 2.1, source: 'MANUAL' }
    ])
  })

  it('marks values filled by AI and not edited as AI_EXTRACTED', () => {
    expect(toBloodTestResults({ phosphorus: 4.6, bun: 30 }, { phosphorus: true }, [])).toEqual([
      { analyte: 'BUN', value: 30, source: 'MANUAL' },
      { analyte: 'PHOS', value: 4.6, source: 'AI_EXTRACTED' }
    ])
  })

  it('keeps an unchanged result as stored, including its source and report details', () => {
    const stored: BloodTestResult = {
      analyte: 'PHOS',
      value: 4.6,
      rawUnit: 'mg/dL',
      referenceRangeText: '3.1-7.5',
      source: 'AI_EXTRACTED'
    }
    expect(toBloodTestResults({ phosphorus: 4.6 }, {}, [stored])).toEqual([stored])
  })

  it('treats an edited value as manual input', () => {
    const stored: BloodTestResult = { analyte: 'PHOS', value: 4.6, source: 'AI_EXTRACTED' }
    expect(toBloodTestResults({ phosphorus: 4.8 }, {}, [stored])).toEqual([
      { analyte: 'PHOS', value: 4.8, source: 'MANUAL' }
    ])
  })

  it('keeps report details but drops the stale raw text when an edited value changes', () => {
    const stored: BloodTestResult = {
      analyte: 'PHOS',
      value: 4.6,
      rawValueText: '4.6',
      rawUnit: 'mg/dL',
      referenceRangeText: '3.1-7.5',
      referenceLow: 3.1,
      referenceHigh: 7.5,
      instrument: 'IDEXX Catalyst One',
      source: 'AI_EXTRACTED'
    }
    expect(toBloodTestResults({ phosphorus: 4.8 }, {}, [stored])).toEqual([
      {
        analyte: 'PHOS',
        value: 4.8,
        rawValueText: undefined,
        rawUnit: 'mg/dL',
        referenceRangeText: '3.1-7.5',
        referenceLow: 3.1,
        referenceHigh: 7.5,
        instrument: 'IDEXX Catalyst One',
        source: 'MANUAL'
      }
    ])
  })

  it('keeps a raw-only result such as "<0.2" when its field is blank', () => {
    const rawOnly: BloodTestResult = { analyte: 'SDMA', rawValueText: '<0.2', source: 'MANUAL' }
    expect(toBloodTestResults({ creatinine: 2.0 }, {}, [rawOnly])).toEqual([
      { analyte: 'CREA', value: 2.0, source: 'MANUAL' },
      rawOnly
    ])
  })

  it('keeps the raw text when a converted value is added to a raw-only result', () => {
    const rawOnly: BloodTestResult = {
      analyte: 'CREA',
      rawValueText: '159',
      rawUnit: 'µmol/L',
      source: 'AI_EXTRACTED'
    }
    expect(toBloodTestResults({ creatinine: 1.8 }, {}, [rawOnly])).toEqual([
      { ...rawOnly, value: 1.8, source: 'MANUAL' }
    ])
  })

  it('drops a stored result whose field was cleared, but keeps analytes the form does not show', () => {
    const stored: BloodTestResult[] = [
      { analyte: 'PHOS', value: 4.6, source: 'MANUAL' },
      { analyte: 'K', value: 4.1, source: 'MANUAL' }
    ]
    expect(toBloodTestResults({ creatinine: 2.0 }, {}, stored)).toEqual([
      { analyte: 'CREA', value: 2.0, source: 'MANUAL' },
      { analyte: 'K', value: 4.1, source: 'MANUAL' }
    ])
  })
})

describe('findBadInputMetrics', () => {
  function makeForm(badInputs: Record<string, boolean>) {
    return {
      elements: {
        namedItem: (name: string) =>
          name in badInputs ? { validity: { badInput: badInputs[name] } } : null
      }
    }
  }

  it('finds number fields whose text is not a number, even though their value reads as blank', () => {
    expect(findBadInputMetrics(makeForm({ bun: false, phosphorus: true }))).toEqual(['phosphorus'])
  })

  it('ignores fields that are missing or have no validity state', () => {
    const form = { elements: { namedItem: (name: string) => (name === 'bun' ? {} : null) } }
    expect(findBadInputMetrics(form)).toEqual([])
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
