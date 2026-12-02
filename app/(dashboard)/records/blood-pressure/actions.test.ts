import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BloodPressureWriteInput, CatProfile } from '@/lib/schemas'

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
vi.mock('@/lib/data/blood-pressure', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data/blood-pressure')>()),
  createBloodPressureReading: mocks.create,
  updateBloodPressureReading: mocks.update,
  deleteBloodPressureReading: mocks.remove
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))

import { BloodPressureReadingNotFoundError } from '@/lib/data/blood-pressure'

import {
  createBloodPressureAction,
  deleteBloodPressureAction,
  updateBloodPressureAction
} from './actions'

const PET_ID = '00000000-0000-4000-8000-000000000002'
const RECORD_ID = '00000000-0000-4000-9000-000000000001'
const values: BloodPressureWriteInput = {
  measuredAt: '2026-11-20T02:15:00.000Z',
  systolicMmHg: 152,
  readingCount: 5,
  method: 'DOPPLER',
  setting: 'CLINIC',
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

describe('createBloodPressureAction', () => {
  it('saves the reading for the logged-in user’s cat, never a pet id from the client', async () => {
    const result = await createBloodPressureAction(IDLE, values)
    expect(result.status).toBe('success')
    expect(mocks.create).toHaveBeenCalledWith(expect.anything(), PET_ID, values)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/records')
  })

  it('rejects invalid input before touching the database', async () => {
    const result = await createBloodPressureAction(IDLE, { ...values, systolicMmHg: 999 })
    expect(result.status).toBe('error')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('explains a future measured time instead of a generic format error', async () => {
    const inOneHour = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    const result = await createBloodPressureAction(IDLE, { ...values, measuredAt: inOneHour })
    expect(result.message).toBe('測量時間不能晚於現在，請確認手機或電腦的時間是否正確')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('requires a logged-in user and a cat profile', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } })
    expect((await createBloodPressureAction(IDLE, values)).message).toBe(
      '登入狀態已過期，請重新登入'
    )
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mocks.getCatProfile.mockResolvedValue(null)
    expect((await createBloodPressureAction(IDLE, values)).message).toBe('請先到設定頁建立貓咪資料')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('hides raw database errors from the client', async () => {
    mocks.create.mockRejectedValue(new Error('relation "blood_pressure_readings" does not exist'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await createBloodPressureAction(IDLE, values)
    expect(result).toEqual({ status: 'error', message: '新增失敗，請稍後再試' })
    consoleError.mockRestore()
  })
})

describe('updateBloodPressureAction', () => {
  it('updates the reading', async () => {
    const result = await updateBloodPressureAction(IDLE, { id: RECORD_ID, values })
    expect(result.status).toBe('success')
    expect(mocks.update).toHaveBeenCalledWith(expect.anything(), RECORD_ID, values)
  })

  it('reports not found when RLS filters the row out', async () => {
    mocks.update.mockRejectedValue(new BloodPressureReadingNotFoundError())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await updateBloodPressureAction(IDLE, { id: RECORD_ID, values })
    expect(result.message).toBe('找不到這筆血壓紀錄，可能已被刪除或沒有權限，請重新整理頁面')
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('rejects an invalid record id', async () => {
    const result = await updateBloodPressureAction(IDLE, { id: 'not-a-uuid', values })
    expect(result.status).toBe('error')
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('deleteBloodPressureAction', () => {
  it('deletes and refreshes the records page', async () => {
    const result = await deleteBloodPressureAction(IDLE, RECORD_ID)
    expect(result.status).toBe('success')
    expect(mocks.remove).toHaveBeenCalledWith(expect.anything(), RECORD_ID)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/records')
  })

  it('reports not found when nothing was deleted', async () => {
    mocks.remove.mockRejectedValue(new BloodPressureReadingNotFoundError())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await deleteBloodPressureAction(IDLE, RECORD_ID)
    expect(result.status).toBe('error')
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
