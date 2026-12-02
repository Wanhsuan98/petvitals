import { describe, expect, it } from 'vitest'

import {
  mapAnalytes,
  type AnalytePrefill,
  type BloodTestPrefill,
  type DetailsPrefill
} from '@/lib/ai/blood-test-extraction'

import {
  countPrefilledFields,
  MISSING_NOTE,
  planPrefill,
  type CurrentFormValues
} from './blood-test-prefill-plan'

const MISSING: AnalytePrefill = {
  value: { status: 'missing' },
  details: undefined,
  sourceLabel: null
}

function details(overrides: Partial<DetailsPrefill> = {}): DetailsPrefill {
  return {
    rawValueText: '',
    rawUnit: '',
    referenceRangeText: '',
    instrument: '',
    measuredAt: '',
    ...overrides
  }
}

function filled(
  value: number,
  unit: string,
  overrides: Partial<DetailsPrefill> = {}
): AnalytePrefill {
  return {
    value: { status: 'filled', value },
    details: details({ rawValueText: String(value), rawUnit: unit, ...overrides }),
    sourceLabel: 'LABEL'
  }
}

function makePrefill(analytes: Partial<BloodTestPrefill['analytes']>): BloodTestPrefill {
  return {
    isBloodTestReport: true,
    testDate: '2026-11-20',
    hospitalName: '安家貓專科動物醫院',
    analytes: { ...mapAnalytes(() => MISSING), ...analytes }
  }
}

function makeCurrent(overrides: Partial<CurrentFormValues> = {}): CurrentFormValues {
  return {
    testDate: '2026-11-27',
    isTestDateDirty: false,
    hospitalName: '',
    instrument: '',
    measuredAt: '',
    results: {},
    ...overrides
  }
}

describe('planPrefill', () => {
  it('fills blank analytes with the value and the report details', () => {
    const plan = planPrefill(
      makePrefill({ PHOS: filled(4.6, 'mg/dL', { referenceRangeText: '3.1-7.5' }) }),
      makeCurrent()
    )
    expect(plan.results.PHOS).toEqual({
      value: 4.6,
      details: details({ rawValueText: '4.6', rawUnit: 'mg/dL', referenceRangeText: '3.1-7.5' })
    })
    expect(plan.notes.PHOS).toContain('報告上為 LABEL，mg/dL')
    expect(plan.testDate).toBe('2026-11-20')
    expect(plan.hospitalName).toBe('安家貓專科動物醫院')
    expect(countPrefilledFields(plan)).toBe(3)
  })

  it('keeps the report details without a value when the unit differs', () => {
    const plan = planPrefill(
      makePrefill({
        CREA: {
          value: { status: 'unit_mismatch', unit: 'umol/L', expectedUnit: 'mg/dL' },
          details: details({ rawValueText: '185', rawUnit: 'umol/L' }),
          sourceLabel: 'CREA'
        }
      }),
      makeCurrent()
    )
    expect(plan.results.CREA?.value).toBe(undefined)
    expect(plan.results.CREA?.details.rawValueText).toBe('185')
    expect(plan.notes.CREA).toContain('請自行換算成 mg/dL')
  })

  it('explains missing core analytes but stays quiet about the others', () => {
    const plan = planPrefill(makePrefill({}), makeCurrent())
    expect(plan.notes.PHOS).toBe(MISSING_NOTE)
    expect(plan.notes.SDMA).toBe(undefined)
    expect(plan.notes.K).toBe(undefined)
  })

  it('never touches analytes the user or a previous page already filled', () => {
    const plan = planPrefill(
      makePrefill({ BUN: filled(32.5, 'mg/dL'), K: filled(4.2, 'mmol/L') }),
      makeCurrent({
        results: { BUN: { value: 40 }, K: { rawUnit: 'mmol/L' } },
        hospitalName: '其他醫院',
        isTestDateDirty: true
      })
    )
    expect(plan.results.BUN).toBe(undefined)
    expect(plan.notes.BUN).toBe(undefined)
    expect(plan.results.K).toBe(undefined)
    expect(plan.hospitalName).toBe(undefined)
    expect(plan.testDate).toBe(undefined)
  })

  it('treats a manually entered 0 as filled, not blank', () => {
    const plan = planPrefill(
      makePrefill({ BUN: filled(32.5, 'mg/dL') }),
      makeCurrent({ results: { BUN: { value: 0 } } })
    )
    expect(plan.results.BUN).toBe(undefined)
  })

  it('moves an instrument and time shared by every filled analyte to the top of the form', () => {
    const shared = { instrument: 'Catalyst One', measuredAt: '2026-11-20T10:15' }
    const plan = planPrefill(
      makePrefill({ CREA: filled(2.1, 'mg/dL', shared), PHOS: filled(4.6, 'mg/dL', shared) }),
      makeCurrent()
    )
    expect(plan.instrument).toBe('Catalyst One')
    expect(plan.measuredAt).toBe('2026-11-20T10:15')
    expect(plan.results.CREA?.details.instrument).toBe('')
    expect(plan.results.PHOS?.details.measuredAt).toBe('')
  })

  it('keeps different instruments on each analyte', () => {
    const plan = planPrefill(
      makePrefill({
        CREA: filled(2.1, 'mg/dL', { instrument: 'Catalyst One' }),
        HCT: filled(35, '%', { instrument: 'ProCyte Dx' })
      }),
      makeCurrent()
    )
    expect(plan.instrument).toBe(undefined)
    expect(plan.results.CREA?.details.instrument).toBe('Catalyst One')
    expect(plan.results.HCT?.details.instrument).toBe('ProCyte Dx')
  })

  it('does not repeat the instrument already at the top on a second page', () => {
    const plan = planPrefill(
      makePrefill({
        K: filled(4.2, 'mmol/L', { instrument: 'Catalyst One' }),
        HCT: filled(35, '%', { instrument: 'ProCyte Dx' })
      }),
      makeCurrent({ instrument: 'Catalyst One' })
    )
    expect(plan.instrument).toBe(undefined)
    expect(plan.results.K?.details.instrument).toBe('')
    expect(plan.results.HCT?.details.instrument).toBe('ProCyte Dx')
  })

  it('does not lift the instrument to the top when the user already entered other results', () => {
    const plan = planPrefill(
      makePrefill({ CREA: filled(2.1, 'mg/dL', { instrument: 'Catalyst One' }) }),
      makeCurrent({ results: { SDMA: { value: 18 } } })
    )
    expect(plan.instrument).toBe(undefined)
    expect(plan.results.CREA?.details.instrument).toBe('Catalyst One')
  })

  it('lifts the instrument when the existing results already name the same one', () => {
    const plan = planPrefill(
      makePrefill({ CREA: filled(2.1, 'mg/dL', { instrument: 'Catalyst One' }) }),
      makeCurrent({ results: { SDMA: { value: 18, instrument: 'Catalyst One' } } })
    )
    expect(plan.instrument).toBe('Catalyst One')
    expect(plan.results.CREA?.details.instrument).toBe('')
  })

  it('moves the top instrument down to earlier results when a new page prints none', () => {
    const plan = planPrefill(
      makePrefill({ HCT: filled(35, '%') }),
      makeCurrent({
        instrument: 'Catalyst One',
        results: { CREA: { value: 2.1 }, PHOS: { value: 4.6, instrument: 'Other' } }
      })
    )
    expect(plan.instrument).toBe('')
    expect(plan.carriedDown).toEqual({ CREA: { instrument: 'Catalyst One' } })
    expect(plan.results.HCT?.details.instrument).toBe('')
  })
})
