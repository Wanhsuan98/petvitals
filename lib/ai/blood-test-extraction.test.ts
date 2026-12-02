import { describe, expect, it } from 'vitest'

import { BLOOD_TEST_ANALYTES } from '@/lib/schemas'

import type { BloodTestAnalyte } from '@/lib/schemas'

import {
  BloodTestExtractionSchema,
  toBloodTestPrefill,
  type BloodTestExtraction,
  type ExtractedResult
} from './blood-test-extraction'
import {
  BLOOD_TEST_EXTRACTION_JSON_SCHEMA,
  MAX_UNION_PARAMETERS
} from './blood-test-extraction-prompt'

const EMPTY: ExtractedResult = {
  value: null,
  rawValueText: null,
  unit: null,
  sourceLabel: null,
  referenceRange: null,
  instrument: null,
  measuredAt: null
}

function result(value: number, unit: string, sourceLabel: string): ExtractedResult {
  return { ...EMPTY, value, rawValueText: String(value), unit, sourceLabel }
}

// 測試用的寫法：項目代碼當鍵，比較好讀；轉成模型實際輸出的 results 陣列（沒給的項目不列）
type ExtractionInput = Omit<BloodTestExtraction, 'results'> &
  Partial<Record<BloodTestAnalyte, ExtractedResult>>

function makeExtraction(overrides: Partial<ExtractionInput> = {}): BloodTestExtraction {
  const input: ExtractionInput = {
    isBloodTestReport: true,
    testDate: '2026-11-20',
    hospitalName: '安家貓專科動物醫院',
    BUN: result(32.5, 'mg/dL', 'BUN'),
    CREA: {
      ...result(2.1, 'mg/dL', 'CREA'),
      referenceRange: '0.8-2.4',
      instrument: 'Catalyst One',
      measuredAt: '2026-11-20T10:15'
    },
    SDMA: result(18, 'μg/dL', 'SDMA'),
    PHOS: result(4.6, 'mg/dL', 'PHOS'),
    HCT: result(35, '%', 'HCT'),
    ...overrides
  }
  return {
    isBloodTestReport: input.isBloodTestReport,
    testDate: input.testDate,
    hospitalName: input.hospitalName,
    results: BLOOD_TEST_ANALYTES.flatMap((analyte) => {
      const extracted = input[analyte]
      return extracted ? [{ analyte, ...extracted }] : []
    })
  }
}

const TODAY = '2026-11-27'

describe('toBloodTestPrefill', () => {
  it('fills values whose unit and range are valid, with the report details', () => {
    const prefill = toBloodTestPrefill(makeExtraction(), TODAY)
    expect(prefill.testDate).toBe('2026-11-20')
    expect(prefill.hospitalName).toBe('安家貓專科動物醫院')
    expect(prefill.analytes.CREA).toEqual({
      value: { status: 'filled', value: 2.1 },
      details: {
        rawValueText: '2.1',
        rawUnit: 'mg/dL',
        referenceRangeText: '0.8-2.4',
        instrument: 'Catalyst One',
        measuredAt: '2026-11-20T10:15'
      },
      sourceLabel: 'CREA'
    })
    expect(prefill.analytes.SDMA.value.status).toBe('filled')
    expect(prefill.analytes.HCT.value.status).toBe('filled')
  })

  it('accepts unit variants regardless of case, spacing and micro sign', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({
        BUN: result(30, 'MG / DL', 'BUN'),
        SDMA: result(15, 'µg/dL', 'SDMA')
      }),
      TODAY
    )
    expect(prefill.analytes.BUN.value.status).toBe('filled')
    expect(prefill.analytes.SDMA.value.status).toBe('filled')
  })

  it('accepts mEq/L for monovalent ions but not for ionized calcium', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({
        K: result(4.2, 'mEq/L', 'K'),
        NA: result(152, 'mmol/L', 'Na'),
        ICA: result(2.5, 'mEq/L', 'iCa')
      }),
      TODAY
    )
    expect(prefill.analytes.K.value).toEqual({ status: 'filled', value: 4.2 })
    expect(prefill.analytes.NA.value).toEqual({ status: 'filled', value: 152 })
    expect(prefill.analytes.ICA.value).toEqual({
      status: 'unit_mismatch',
      unit: 'mEq/L',
      expectedUnit: 'mmol/L'
    })
  })

  it('never converts SI units, but keeps the report details so the result is not lost', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({ CREA: result(185, 'umol/L', 'CREA') }),
      TODAY
    )
    expect(prefill.analytes.CREA.value).toEqual({
      status: 'unit_mismatch',
      unit: 'umol/L',
      expectedUnit: 'mg/dL'
    })
    expect(prefill.analytes.CREA.details).toMatchObject({ rawValueText: '185', rawUnit: 'umol/L' })
  })

  it('keeps results such as "<0.2" as raw text without a value', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({
        SDMA: { ...EMPTY, rawValueText: '<0.2', unit: 'µg/dL', sourceLabel: 'SDMA' }
      }),
      TODAY
    )
    expect(prefill.analytes.SDMA.value).toEqual({ status: 'raw_only' })
    expect(prefill.analytes.SDMA.details?.rawValueText).toBe('<0.2')
  })

  it('does not trust a value the model read from a result such as "<10"', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({ SDMA: { ...result(10, 'µg/dL', 'SDMA'), rawValueText: '<10' } }),
      TODAY
    )
    expect(prefill.analytes.SDMA.value).toEqual({ status: 'raw_only' })
    expect(prefill.analytes.SDMA.details?.rawValueText).toBe('<10')
  })

  it('does not assume a unit when the report shows none', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({ PHOS: { ...result(4.6, '', 'P'), unit: null } }),
      TODAY
    )
    expect(prefill.analytes.PHOS.value).toEqual({ status: 'no_unit' })
  })

  it('treats HCT reported as a fraction (L/L) as a unit mismatch', () => {
    const prefill = toBloodTestPrefill(makeExtraction({ HCT: result(0.35, 'L/L', 'HCT') }), TODAY)
    expect(prefill.analytes.HCT.value.status).toBe('unit_mismatch')
  })

  it('rejects values outside the form validation range', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({
        CREA: result(210, 'mg/dL', 'CREA'),
        BUN: result(0, 'mg/dL', 'BUN')
      }),
      TODAY
    )
    expect(prefill.analytes.CREA.value).toEqual({ status: 'out_of_range', value: 210 })
    expect(prefill.analytes.BUN.value).toEqual({ status: 'out_of_range', value: 0 })
  })

  it('marks missing analytes without guessing and without report details', () => {
    const prefill = toBloodTestPrefill(makeExtraction(), TODAY)
    expect(prefill.analytes.K).toEqual({
      value: { status: 'missing' },
      details: undefined,
      sourceLabel: null
    })
  })

  it('drops malformed or future measured times and clips long text', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({
        K: { ...result(4.2, 'mmol/L', 'K'), measuredAt: '2026-11-28T09:00' },
        NA: { ...result(152, 'mmol/L', 'Na'), measuredAt: '2026/11/20 09:00' },
        TCO2: { ...result(20, 'mmol/L', 'TCO2'), measuredAt: '2026-11-20 09:00' },
        CL: { ...result(118, 'mmol/L', 'Cl'), instrument: '儀'.repeat(50) }
      }),
      TODAY
    )
    expect(prefill.analytes.K.details?.measuredAt).toBe('')
    expect(prefill.analytes.NA.details?.measuredAt).toBe('')
    expect(prefill.analytes.TCO2.details?.measuredAt).toBe('2026-11-20T09:00')
    expect(prefill.analytes.CL.details?.instrument).toHaveLength(40)
  })

  it('drops invalid or future test dates', () => {
    expect(toBloodTestPrefill(makeExtraction({ testDate: '2026-02-30' }), TODAY).testDate).toBe(
      undefined
    )
    expect(toBloodTestPrefill(makeExtraction({ testDate: '2026-11-28' }), TODAY).testDate).toBe(
      undefined
    )
    expect(toBloodTestPrefill(makeExtraction({ testDate: '115/11/20' }), TODAY).testDate).toBe(
      undefined
    )
  })

  it('truncates long hospital names to the 30-character limit', () => {
    const prefill = toBloodTestPrefill(makeExtraction({ hospitalName: '院'.repeat(40) }), TODAY)
    expect(prefill.hospitalName).toHaveLength(30)
  })

  it('prefills nothing when the photo is not a blood test report', () => {
    const prefill = toBloodTestPrefill(
      makeExtraction({ isBloodTestReport: false, testDate: '2026-11-20' }),
      TODAY
    )
    expect(prefill.isBloodTestReport).toBe(false)
    expect(prefill.testDate).toBe(undefined)
    expect(
      Object.values(prefill.analytes).every(
        (analyte) => analyte.value.status === 'missing' && analyte.details === undefined
      )
    ).toBe(true)
  })
})

describe('BloodTestExtractionSchema', () => {
  it('rejects an unknown analyte code', () => {
    const extraction = makeExtraction()
    const results = [...extraction.results, { ...EMPTY, analyte: 'GLU' }]
    expect(BloodTestExtractionSchema.safeParse({ ...extraction, results }).success).toBe(false)
  })

  it('uses the first entry when the model lists an analyte twice', () => {
    const extraction = makeExtraction({ PHOS: undefined })
    extraction.results.push(
      { analyte: 'PHOS', ...result(4.6, 'mg/dL', 'P') },
      { analyte: 'PHOS', ...result(5.1, 'mg/dL', 'P') }
    )
    expect(toBloodTestPrefill(extraction, TODAY).analytes.PHOS.value).toEqual({
      status: 'filled',
      value: 4.6
    })
  })
})

// API 限制 structured output 的聯集型別參數最多 16 個，超過會直接回 400（實測踩過）。
// 「編譯出的語法太大」的限制無法在本機檢查，schema 改大時要實際呼叫一次 API 確認
function countUnionParameters(schema: unknown): number {
  if (typeof schema !== 'object' || schema === null) return 0
  const isUnion =
    ('anyOf' in schema && Array.isArray(schema.anyOf)) ||
    ('type' in schema && Array.isArray(schema.type))
  return (
    (isUnion ? 1 : 0) +
    Object.values(schema).reduce<number>((sum, child) => sum + countUnionParameters(child), 0)
  )
}

describe('BLOOD_TEST_EXTRACTION_JSON_SCHEMA', () => {
  it('offers every analyte code and stays within the structured output union parameter limit', () => {
    const json = JSON.stringify(BLOOD_TEST_EXTRACTION_JSON_SCHEMA)
    for (const analyte of BLOOD_TEST_ANALYTES) expect(json).toContain(`"${analyte}"`)
    expect(countUnionParameters(BLOOD_TEST_EXTRACTION_JSON_SCHEMA)).toBe(1)
    expect(countUnionParameters(BLOOD_TEST_EXTRACTION_JSON_SCHEMA)).toBeLessThanOrEqual(
      MAX_UNION_PARAMETERS
    )
  })

  it('maps blank text fields from the model back to null', () => {
    const blank = {
      value: null,
      rawValueText: '',
      unit: '',
      sourceLabel: '',
      referenceRange: '',
      instrument: '',
      measuredAt: ''
    }
    const parsed = BloodTestExtractionSchema.parse({
      isBloodTestReport: true,
      testDate: '',
      hospitalName: ' ',
      results: [
        { ...blank, analyte: 'CREA', value: 2.1 },
        { ...blank, analyte: 'PHOS', value: 4.6, rawValueText: '4.6', sourceLabel: 'P' }
      ]
    })
    expect(parsed.testDate).toBe(null)
    expect(parsed.hospitalName).toBe(null)
    expect(parsed.results[0]?.unit).toBe(null)
    expect(toBloodTestPrefill(parsed, TODAY).analytes.PHOS.value).toEqual({ status: 'no_unit' })
  })
})
