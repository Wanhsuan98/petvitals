import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AiCallOutcome } from '@/lib/ai/anthropic'
import type { CareSummaryOutput } from '@/lib/ai/care-summary-output'
import type { CatProfile, DailyCareLog, Prescription } from '@/lib/schemas'
import { toTaipeiDateString } from '@/lib/utils'

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getCatProfile: vi.fn(),
  listDailyCareLogs: vi.fn(),
  listPrescriptions: vi.fn(),
  claim: vi.fn(),
  finish: vi.fn(),
  remaining: vi.fn(),
  generate: vi.fn<() => Promise<AiCallOutcome<CareSummaryOutput>>>(),
  save: vi.fn(),
  revalidatePath: vi.fn()
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser } })
}))
vi.mock('@/lib/data/cat-profile', () => ({ getCatProfile: mocks.getCatProfile }))
vi.mock('@/lib/data/daily-care-logs', () => ({ listDailyCareLogs: mocks.listDailyCareLogs }))
vi.mock('@/lib/data/blood-tests', () => ({ listBloodTests: async () => [] }))
vi.mock('@/lib/data/blood-pressure', () => ({ listBloodPressureReadings: async () => [] }))
vi.mock('@/lib/data/urine-tests', () => ({ listUrineTests: async () => [] }))
vi.mock('@/lib/data/prescriptions', () => ({ listPrescriptions: mocks.listPrescriptions }))
vi.mock('@/lib/data/ai-usage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data/ai-usage')>()),
  claimAiUsage: mocks.claim,
  finishAiUsage: mocks.finish,
  getRemainingAiUsage: mocks.remaining
}))
vi.mock('@/lib/data/care-summaries', () => ({ saveCareSummary: mocks.save }))
vi.mock('@/lib/ai/anthropic', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/anthropic')>()),
  createAnthropicClient: () => ({})
}))
vi.mock('@/lib/ai/generate-care-summary', () => ({ generateCareSummary: mocks.generate }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))

import { AiUsageLimitError } from '@/lib/data/ai-usage'

import { generateCareSummaryAction } from './care-summary-actions'

const PET_ID = '00000000-0000-4000-8000-000000000002'
const catProfile: CatProfile = {
  id: PET_ID,
  ownerId: '00000000-0000-4000-8000-000000000001',
  name: '小橘',
  birthYear: 2019,
  targetWeightKg: 4.2,
  irisStage: 'STAGE_2',
  dailyFluidTargetMl: 200,
  subQFluidPrescribedMl: 100,
  subQFluidFrequencyPerDay: 1
}

// 依伺服器的台北今天往回推，近 6 個月內
function makeLogs(count: number): DailyCareLog[] {
  const today = toTaipeiDateString(new Date())
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(`${today}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() - index)
    const day = date.toISOString().slice(0, 10)
    return {
      petId: PET_ID,
      recordedAt: `${day}T01:00:00.000Z`,
      date: day,
      subQFluidMl: 100,
      waterIntakeMl: 150,
      appetiteLevel: 'NORMAL',
      vomitCount: 0
    }
  })
}

const prescription: Prescription = {
  id: '00000000-0000-4000-b000-000000000001',
  petId: PET_ID,
  name: '降磷劑',
  kind: 'MEDICATION'
}

const usage = { inputTokens: 1000, outputTokens: 500 }
function succeeded(data: Partial<CareSummaryOutput> = {}): AiCallOutcome<CareSummaryOutput> {
  return {
    status: 'SUCCEEDED',
    model: 'claude-opus-5-5',
    usage,
    data: {
      recentChanges: [{ metric: 'MEDICATION', text: '[藥物A] 開始後的這段期間飲水持平。' }],
      systemAlerts: [],
      questionsForVet: ['[藥物A] 是否維持目前的用法？'],
      dataNote: '',
      ...data
    }
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
  mocks.getCatProfile.mockResolvedValue(catProfile)
  mocks.listDailyCareLogs.mockResolvedValue(makeLogs(10))
  mocks.listPrescriptions.mockResolvedValue([prescription])
  mocks.claim.mockResolvedValue('usage-1')
  mocks.remaining.mockResolvedValue(4)
  mocks.save.mockImplementation(async (_supabase, _petId, summary, period) => ({
    summary,
    periodStart: period.start,
    periodEnd: period.end,
    generatedAt: '2026-12-04T08:00:00.000Z'
  }))
})

describe('generateCareSummaryAction', () => {
  it('does not call the AI or count usage when there is not enough data', async () => {
    mocks.listDailyCareLogs.mockResolvedValue(makeLogs(3))
    const result = await generateCareSummaryAction()
    expect(result).toMatchObject({
      status: 'error',
      message: '資料不足，至少需要 7 天的照護紀錄或 1 筆血檢'
    })
    expect(mocks.claim).not.toHaveBeenCalled()
    expect(mocks.generate).not.toHaveBeenCalled()
  })

  it('stops when the daily limit is reached', async () => {
    mocks.claim.mockRejectedValue(new AiUsageLimitError())
    const result = await generateCareSummaryAction()
    expect(result).toEqual({
      status: 'error',
      message: '今天的整理次數已用完，明天再試',
      remaining: 0
    })
    expect(mocks.generate).not.toHaveBeenCalled()
  })

  it('saves the summary with medication names restored and refreshes home and report', async () => {
    mocks.generate.mockResolvedValue(succeeded())
    const result = await generateCareSummaryAction()
    expect(result.status).toBe('success')
    expect(result.saved?.summary.questionsForVet).toEqual(['「降磷劑」 是否維持目前的用法？'])
    expect(result.remaining).toBe(4)
    expect(mocks.finish).toHaveBeenCalledWith(expect.anything(), 'usage-1', {
      status: 'SUCCEEDED',
      model: 'claude-opus-5-5',
      inputTokens: 1000,
      outputTokens: 500,
      errorCode: undefined
    })
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/')
    // 產生時間記為讀取資料的時間，產生期間新增的紀錄才會觸發「有新增的紀錄」提示
    expect(mocks.save).toHaveBeenCalledWith(
      expect.anything(),
      PET_ID,
      expect.anything(),
      expect.anything(),
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/)
    )
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/report/${PET_ID}`)
    // 送給 AI 的輸入沒有名稱
    expect(JSON.stringify(mocks.generate.mock.calls[0])).not.toContain('降磷劑')
  })

  it('records content that fails the checks as INVALID and does not save it', async () => {
    mocks.generate.mockResolvedValue(succeeded({ questionsForVet: ['建議停藥嗎？'] }))
    const result = await generateCareSummaryAction()
    expect(result).toMatchObject({ status: 'error', message: '目前無法產生摘要，請稍後再試' })
    expect(mocks.finish).toHaveBeenCalledWith(
      expect.anything(),
      'usage-1',
      expect.objectContaining({ status: 'INVALID', errorCode: 'BANNED_PATTERN' })
    )
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('reports API failures without saving', async () => {
    mocks.generate.mockResolvedValue({ status: 'FAILED', errorCode: 'TIMEOUT' })
    const result = await generateCareSummaryAction()
    expect(result.status).toBe('error')
    expect(mocks.finish).toHaveBeenCalledWith(
      expect.anything(),
      'usage-1',
      expect.objectContaining({ status: 'FAILED', errorCode: 'TIMEOUT' })
    )
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('still shows the summary when saving fails', async () => {
    mocks.generate.mockResolvedValue(succeeded())
    mocks.save.mockRejectedValue(new Error('db down'))
    const result = await generateCareSummaryAction()
    expect(result.status).toBe('success')
    expect(result.message).toContain('沒有保存成功')
  })
})
