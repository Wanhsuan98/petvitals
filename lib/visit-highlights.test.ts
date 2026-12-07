import { describe, expect, it } from 'vitest'

import { summarizeBloodPressureSubstage, summarizeProteinuriaSubstage } from '@/lib/iris-substage'
import type { BloodTest, BloodTestAnalyte, DailyCareLog } from '@/lib/schemas'

import { buildVisitHighlights, formatMonthDay } from './visit-highlights'

const PET_ID = '00000000-0000-4000-8000-000000000002'
const TODAY = '2026-12-07'

function makeBloodTest(
  testDate: string,
  results: Partial<Record<BloodTestAnalyte, number>>
): BloodTest {
  return {
    id: `00000000-0000-4000-8000-${testDate.replaceAll('-', '').padStart(12, '0')}`,
    petId: PET_ID,
    testDate,
    results: Object.entries(results).map(([analyte, value]) => ({
      analyte: analyte as BloodTestAnalyte,
      value: value as number,
      source: 'MANUAL' as const
    })),
    createdAt: `${testDate}T00:00:00.000Z`
  }
}

function makeWeightLog(date: string, weightKg: number): DailyCareLog {
  return {
    id: `00000000-0000-4000-c000-${date.replaceAll('-', '').padStart(12, '0')}`,
    petId: PET_ID,
    date,
    recordedAt: `${date}T01:00:00.000Z`,
    weightKg,
    subQFluidMl: 0,
    waterIntakeMl: 0,
    appetiteLevel: 'NORMAL',
    vomitCount: 0
  }
}

const noPressure = summarizeBloodPressureSubstage([])
const noUpc = summarizeProteinuriaSubstage([])
const noAlert = { isAlert: false, dropRate: 0 }

function build(overrides: Partial<Parameters<typeof buildVisitHighlights>[0]> = {}) {
  return buildVisitHighlights({
    irisStage: 'STAGE_1',
    bloodTests: [],
    bloodPressure: noPressure,
    proteinuria: noUpc,
    dailyCareLogs: [],
    weightAlert: noAlert,
    today: TODAY,
    ...overrides
  })
}

describe('buildVisitHighlights', () => {
  it('lists everything as missing when there are no records', () => {
    const result = build()
    expect(result.attention).toEqual([])
    expect(result.normal).toEqual([])
    expect(result.missing).toEqual(['血磷', '近 7 天體重', '血壓（醫院量）', '尿蛋白（UPC）'])
  })

  it('flags high phosphorus and a higher stage with plain-language questions', () => {
    const result = build({
      bloodTests: [
        makeBloodTest('2026-09-20', { CREA: 1.2, PHOS: 3.0 }),
        makeBloodTest('2026-10-28', { CREA: 3.3, PHOS: 5.4 })
      ]
    })
    const [phosphorus, stage] = result.attention
    expect(phosphorus).toMatchObject({
      key: 'PHOSPHORUS',
      title: '血磷 5.4 mg/dL',
      chip: '偏高',
      tone: 'alert',
      detail: '10/28・第 1 期的控制目標 2.7–4.5 mg/dL'
    })
    expect(phosphorus.explanation).toContain('可以請獸醫說明')
    expect(stage).toMatchObject({
      key: 'STAGE_HINT',
      chip: '需確認',
      tone: 'caution',
      detail: '10/28 肌酸酐 3.3 mg/dL・落在 IRIS 第 3 期範圍'
    })
    expect(stage.explanation).toContain('App 設定的是第 1 期')
  })

  it('treats in-target phosphorus and a matching stage as normal', () => {
    const result = build({
      irisStage: 'STAGE_3',
      bloodTests: [makeBloodTest('2026-10-28', { CREA: 3.3, PHOS: 4.8 })]
    })
    expect(result.attention).toEqual([])
    expect(result.normal.map((item) => item.title)).toEqual(['血磷', '分期'])
  })

  it('names the SDMA value when SDMA drives the stage hint', () => {
    const result = build({ bloodTests: [makeBloodTest('2026-11-02', { SDMA: 30 })] })
    expect(result.attention[0].detail).toBe('11/02 SDMA 30 µg/dL・落在 IRIS 第 3 期範圍')
  })

  it('uses the substage colours for blood pressure and UPC, and mentions inflammation', () => {
    const result = build({
      bloodPressure: summarizeBloodPressureSubstage([
        {
          date: '2026-12-02',
          measuredAt: '2026-12-02T02:00:00.000Z',
          systolicMmHg: 150,
          setting: 'CLINIC',
          isTreating: false
        }
      ]),
      proteinuria: summarizeProteinuriaSubstage([
        { testDate: '2026-11-20', upc: 0.5, inflammationSigns: 'PRESENT', isTreating: true }
      ])
    })
    const pressure = result.attention.find((item) => item.key === 'BLOOD_PRESSURE')
    expect(pressure).toMatchObject({
      chip: '高血壓前期',
      tone: 'caution',
      detail: '12/02 醫院量・共 1 次'
    })
    expect(pressure?.chipRgb).toBeDefined()
    const upc = result.attention.find((item) => item.key === 'URINE_PROTEIN')
    expect(upc).toMatchObject({ chip: '蛋白尿', tone: 'alert', detail: '11/20・共 1 次・治療中' })
    expect(upc?.explanation).toMatch(/^這次尿檢有發炎或出血跡象/)
  })

  it('shows a weight drop as an alert, and a stable weight as normal', () => {
    const logs = [makeWeightLog('2026-12-03', 5.0), makeWeightLog('2026-12-06', 4.8)]
    const alerted = build({ dailyCareLogs: logs, weightAlert: { isAlert: true, dropRate: 4 } })
    expect(alerted.attention[0]).toMatchObject({ key: 'WEIGHT', chip: '下滑 4%', tone: 'alert' })

    const stable = build({ dailyCareLogs: logs })
    expect(stable.normal).toContainEqual({ title: '體重', text: '近 7 天沒有明顯下滑（4.8 kg）' })
  })

  it('treats a single recent weight as not enough to judge', () => {
    const result = build({
      dailyCareLogs: [makeWeightLog('2026-11-01', 5), makeWeightLog('2026-12-06', 5)]
    })
    expect(result.missing).toContain('近 7 天體重（只有 1 筆，無法比較）')
  })

  it('skips weight until the device date is known', () => {
    const result = build({ today: '' })
    expect(result.missing).not.toContain('近 7 天體重')
    expect(result.normal.some((item) => item.title === '體重')).toBe(false)
  })

  it('never uses diagnostic or treatment wording', () => {
    const result = build({
      bloodTests: [makeBloodTest('2026-10-28', { CREA: 6, PHOS: 1.5 })],
      bloodPressure: summarizeBloodPressureSubstage([
        {
          date: '2026-12-02',
          measuredAt: '2026-12-02T02:00:00.000Z',
          systolicMmHg: 190,
          setting: 'CLINIC',
          isTreating: false
        }
      ]),
      weightAlert: { isAlert: true, dropRate: 5 }
    })
    for (const item of result.attention) {
      expect(item.explanation).not.toMatch(/確診|診斷為|惡化|預後|建議(使用|服用|增加|減少)|劑量/)
    }
  })
})

describe('formatMonthDay', () => {
  it('drops the year', () => {
    expect(formatMonthDay('2026-03-09')).toBe('03/09')
  })
})
