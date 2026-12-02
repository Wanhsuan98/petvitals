import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { UrineTestWriteInput, CatProfile } from '@/lib/schemas'

const mocks = vi.hoisted(() => ({
  getUser: vi.fn<() => Promise<{ data: { user: { id: string } | null } }>>(),
  getCatProfile: vi.fn<() => Promise<CatProfile | null>>(),
  create: vi.fn<(supabase: unknown, petId: string, input: unknown) => Promise<void>>(),
  update: vi.fn<(supabase: unknown, id: string, input: unknown) => Promise<void>>(),
  remove: vi.fn<(supabase: unknown, id: string) => Promise<void>>(),
  revalidatePath: vi.fn()
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser } })
}))
vi.mock('@/lib/data/cat-profile', () => ({ getCatProfile: mocks.getCatProfile }))
vi.mock('@/lib/data/urine-tests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data/urine-tests')>()),
  createUrineTest: mocks.create,
  updateUrineTest: mocks.update,
  deleteUrineTest: mocks.remove
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))

import { UrineTestNotFoundError } from '@/lib/data/urine-tests'

import { createUrineTestAction, deleteUrineTestAction, updateUrineTestAction } from './actions'

const PET_ID = '00000000-0000-4000-8000-000000000002'
const RECORD_ID = '00000000-0000-4000-9000-000000000001'
const values: UrineTestWriteInput = {
  testDate: '2026-11-20',
  usg: 1.02,
  upc: 0.15,
  sampleMethod: 'CYSTOCENTESIS',
  inflammationSigns: 'NONE',
  isTreating: false
}
const IDLE = { status: 'idle' } as const

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
  mocks.getCatProfile.mockResolvedValue({
    id: PET_ID,
    ownerId: '00000000-0000-4000-8000-000000000001',
    name: '小橘',
    birthYear: 2019,
    targetWeightKg: 4.2,
    irisStage: 'STAGE_2',
    dailyFluidTargetMl: 200,
    subQFluidPrescribedMl: 100,
    subQFluidFrequencyPerDay: 1
  })
})

describe('createUrineTestAction', () => {
  it('saves the test for the logged-in user’s cat, never a pet id from the client', async () => {
    const result = await createUrineTestAction(IDLE, values)
    expect(result.status).toBe('success')
    expect(mocks.create).toHaveBeenCalledWith(expect.anything(), PET_ID, values)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/records')
  })

  it('rejects invalid input before touching the database', async () => {
    const result = await createUrineTestAction(IDLE, { ...values, usg: undefined, upc: undefined })
    expect(result.status).toBe('error')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('explains a test date far in the future instead of a generic format error', async () => {
    const inThreeDays = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const result = await createUrineTestAction(IDLE, { ...values, testDate: inThreeDays })
    expect(result.message).toBe('檢驗日期不能晚於今天，請確認手機或電腦的日期是否正確')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('requires a logged-in user and a cat profile', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } })
    expect((await createUrineTestAction(IDLE, values)).message).toBe('登入狀態已過期，請重新登入')
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mocks.getCatProfile.mockResolvedValue(null)
    expect((await createUrineTestAction(IDLE, values)).message).toBe('請先到設定頁建立貓咪資料')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('hides raw database errors from the client', async () => {
    mocks.create.mockRejectedValue(new Error('relation "urine_tests" does not exist'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await createUrineTestAction(IDLE, values)
    expect(result).toEqual({ status: 'error', message: '新增失敗，請稍後再試' })
    consoleError.mockRestore()
  })
})

describe('updateUrineTestAction', () => {
  it('updates the test', async () => {
    const result = await updateUrineTestAction(IDLE, { id: RECORD_ID, values })
    expect(result.status).toBe('success')
    expect(mocks.update).toHaveBeenCalledWith(expect.anything(), RECORD_ID, values)
  })

  it('reports not found when RLS filters the row out', async () => {
    mocks.update.mockRejectedValue(new UrineTestNotFoundError())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await updateUrineTestAction(IDLE, { id: RECORD_ID, values })
    expect(result.message).toBe('找不到這筆尿檢紀錄，可能已被刪除或沒有權限，請重新整理頁面')
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('rejects an invalid record id', async () => {
    const result = await updateUrineTestAction(IDLE, { id: 'not-a-uuid', values })
    expect(result.status).toBe('error')
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('deleteUrineTestAction', () => {
  it('deletes and refreshes the records page', async () => {
    const result = await deleteUrineTestAction(IDLE, RECORD_ID)
    expect(result.status).toBe('success')
    expect(mocks.remove).toHaveBeenCalledWith(expect.anything(), RECORD_ID)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/records')
  })

  it('reports not found when nothing was deleted', async () => {
    mocks.remove.mockRejectedValue(new UrineTestNotFoundError())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await deleteUrineTestAction(IDLE, RECORD_ID)
    expect(result.status).toBe('error')
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
