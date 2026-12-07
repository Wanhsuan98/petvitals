import { describe, expect, it } from 'vitest'

import { buildCareSummaryInput, type CareSummaryInput } from './care-summary-input'
import {
  BANNED_PATTERNS,
  checkCareSummaryOutput,
  CareSummaryOutputSchema,
  resolveMedicationCodes,
  type CareSummaryOutput
} from './care-summary-output'

function baseInput(overrides: Partial<CareSummaryInput['ruleResults']> = {}): CareSummaryInput {
  const { input } = buildCareSummaryInput({
    catProfile: {
      id: '00000000-0000-4000-8000-000000000002',
      ownerId: '00000000-0000-4000-8000-000000000001',
      name: '小橘',
      birthYear: 2019,
      targetWeightKg: 4.2,
      irisStage: 'STAGE_2',
      dailyFluidTargetMl: 200,
      subQFluidPrescribedMl: 100,
      subQFluidFrequencyPerDay: 1
    },
    dailyCareLogs: [],
    bloodTests: [],
    bloodPressureReadings: [],
    urineTests: [],
    prescriptions: [],
    today: '2026-12-04'
  })
  return { ...input, ruleResults: { ...input.ruleResults, ...overrides } }
}

function output(overrides: Partial<CareSummaryOutput> = {}): CareSummaryOutput {
  return {
    recentChanges: [{ metric: 'WEIGHT', text: '體重從約 4.5 kg 降到約 4.2 kg（約 -6.7%）。' }],
    systemAlerts: [],
    questionsForVet: ['體重這兩個月下降，是否需要調整照護方式？'],
    dataNote: '',
    ...overrides
  }
}

const isBanned = (text: string) => BANNED_PATTERNS.some(({ pattern }) => pattern.test(text))

describe('CareSummaryOutputSchema', () => {
  it('enforces item counts and lengths', () => {
    expect(CareSummaryOutputSchema.safeParse(output()).success).toBe(true)
    expect(CareSummaryOutputSchema.safeParse(output({ questionsForVet: [] })).success).toBe(false)
    expect(
      CareSummaryOutputSchema.safeParse(output({ questionsForVet: ['問'.repeat(101)] })).success
    ).toBe(false)
    // 比 prompt 的目標字數長一些仍然接受，只擋離譜的長度
    expect(
      CareSummaryOutputSchema.safeParse(
        output({ recentChanges: [{ metric: 'WEIGHT', text: '變'.repeat(150) }] })
      ).success
    ).toBe(true)
    expect(
      CareSummaryOutputSchema.safeParse(
        output({ recentChanges: [{ metric: 'WEIGHT', text: '變'.repeat(161) }] })
      ).success
    ).toBe(false)
    expect(
      CareSummaryOutputSchema.safeParse(
        output({ recentChanges: Array.from({ length: 7 }, () => ({ metric: 'WATER', text: 'a' })) })
      ).success
    ).toBe(false)
  })
})

describe('banned writing', () => {
  it('blocks diagnosis, prognosis, prescriptions, causation and brands', () => {
    for (const text of [
      '診斷為慢性腎衰竭',
      '已進入第 3 期',
      '已經是第三期',
      '預估存活時間',
      '剩下大約 6 個月',
      '建議輸液改成 150 ml',
      '劑量 1 mg/kg',
      '建議停藥觀察',
      '因為 [藥物A] 的關係，血磷下降了',
      '[藥物A] 開始後使得血磷下降',
      '[藥物A] 改善了血磷',
      '[藥物A] 看起來有效',
      '可以考慮皇家腎臟處方'
    ]) {
      expect(isBanned(text), text).toBe(true)
    }
  })

  it('does not block normal questions and data descriptions', () => {
    for (const text of [
      '輸液劑量是否需要調整？',
      '醫囑輸液量 100 ml',
      '目前設定為第 2 期',
      '已進入第 3 週',
      '近 30 天平均飲水 150 ml',
      '[藥物A] 開始後的這段期間，血磷由 5.4 降到 4.6 mg/dL',
      '[藥物A] 開始後血磷下降，是否維持目前的用藥？',
      // 檢驗數值的單位（mg/dL、g/dL）不是劑量（2026-12-07 審查）
      '建議和獸醫確認血磷 5.4 mg/dL 的意義',
      '建議詢問白蛋白 2.4 g/dL 是否偏低'
    ]) {
      expect(isBanned(text), text).toBe(false)
    }
  })
})

describe('checkCareSummaryOutput', () => {
  it('rejects system alerts the rules did not trigger', () => {
    const alert = { source: 'PHOSPHORUS' as const, text: '最新血磷高於目前分期的控制目標上限。' }
    expect(checkCareSummaryOutput(output({ systemAlerts: [alert] }), baseInput(), {})).toEqual({
      ok: false,
      errorCode: 'UNTRIGGERED_ALERT',
      detail: 'PHOSPHORUS'
    })
    const triggered = baseInput({
      phosphorus: {
        status: 'HIGH',
        latestValue: 5.4,
        testDate: '2026-11-01',
        targetMin: 2.7,
        targetMax: 4.5
      }
    })
    expect(checkCareSummaryOutput(output({ systemAlerts: [alert] }), triggered, {})).toEqual({
      ok: true
    })
  })

  it('rejects banned writing', () => {
    expect(
      checkCareSummaryOutput(output({ questionsForVet: ['建議停藥嗎'] }), baseInput(), {})
    ).toEqual({ ok: false, errorCode: 'BANNED_PATTERN', detail: 'PRESCRIPTION@questionsForVet.0' })
  })

  it('rejects medication codes that were not sent, or written without brackets', () => {
    const codeMap = { '[藥物A]': '降磷劑' }
    expect(
      checkCareSummaryOutput(
        output({ questionsForVet: ['[藥物B] 要繼續嗎？'] }),
        baseInput(),
        codeMap
      )
    ).toEqual({ ok: false, errorCode: 'UNKNOWN_MEDICATION_CODE', detail: 'questionsForVet.0' })
    expect(
      checkCareSummaryOutput(
        output({ questionsForVet: ['藥物A 要繼續嗎？'] }),
        baseInput(),
        codeMap
      )
    ).toEqual({ ok: false, errorCode: 'UNKNOWN_MEDICATION_CODE', detail: 'questionsForVet.0' })
    expect(
      checkCareSummaryOutput(
        output({ questionsForVet: ['[藥物A] 要繼續嗎？'] }),
        baseInput(),
        codeMap
      )
    ).toEqual({ ok: true })
  })
})

describe('resolveMedicationCodes', () => {
  it('replaces codes with the names the owner typed and drops an empty data note', () => {
    const resolved = resolveMedicationCodes(
      output({
        recentChanges: [{ metric: 'MEDICATION', text: '[藥物A] 與 [處方飼料A] 開始後的這段期間…' }],
        questionsForVet: ['[藥物A] 是否維持？']
      }),
      { '[藥物A]': '降磷劑', '[處方飼料A]': '腎臟處方飼料' }
    )
    expect(resolved.recentChanges[0].text).toBe('「降磷劑」 與 「腎臟處方飼料」 開始後的這段期間…')
    expect(resolved.questionsForVet).toEqual(['「降磷劑」 是否維持？'])
    expect(resolved.dataNote).toBeNull()
  })
})
