import { describe, expect, it } from 'vitest'

import type { BloodTestResult } from '@/lib/schemas'

import { BloodTestPayloadSchema, isMissingReportConfirmation } from './blood-test-payload'

function payload(results: BloodTestResult[], hasConfirmedReport = false) {
  return BloodTestPayloadSchema.parse({
    test: { testDate: '2026-11-20', results },
    hasConfirmedReport
  })
}

const AI_CREA: BloodTestResult = { analyte: 'CREA', value: 2.1, source: 'AI_EXTRACTED' }

describe('isMissingReportConfirmation', () => {
  it('requires confirmation for new AI values', () => {
    expect(isMissingReportConfirmation(payload([AI_CREA]))).toBe(true)
    expect(isMissingReportConfirmation(payload([AI_CREA], true))).toBe(false)
  })

  it('does not ask again for AI values confirmed when the record was created', () => {
    expect(isMissingReportConfirmation(payload([AI_CREA]), [AI_CREA])).toBe(false)
  })

  it('still asks when an AI value differs from the saved one', () => {
    const saved: BloodTestResult = { ...AI_CREA, value: 1.9 }
    expect(isMissingReportConfirmation(payload([AI_CREA]), [saved])).toBe(true)
  })

  it('ignores manual results', () => {
    const manual: BloodTestResult = { analyte: 'PHOS', value: 4.6, source: 'MANUAL' }
    expect(isMissingReportConfirmation(payload([manual]))).toBe(false)
  })
})
