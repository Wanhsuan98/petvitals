import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { CatProfile, PrescriptionWriteInput } from '@/lib/schemas'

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
vi.mock('@/lib/data/prescriptions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data/prescriptions')>()),
  createPrescription: mocks.create,
  updatePrescription: mocks.update,
  deletePrescription: mocks.remove
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))

import { PrescriptionNotFoundError } from '@/lib/data/prescriptions'

import {
  createPrescriptionAction,
  deletePrescriptionAction,
  updatePrescriptionAction
} from './actions'

const PET_ID = '00000000-0000-4000-8000-000000000002'
const RECORD_ID = '00000000-0000-4000-b000-000000000001'
const values: PrescriptionWriteInput = {
  name: '降磷劑',
  kind: 'MEDICATION',
  dosage: '1/4 顆，每天 2 次',
  startDate: '2026-11-01'
}
const IDLE = { status: 'idle' } as const

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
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

describe('createPrescriptionAction', () => {
  it('saves the item for the logged-in user’s cat and refreshes home and settings', async () => {
    const result = await createPrescriptionAction(IDLE, values)
    expect(result.status).toBe('success')
    expect(mocks.create).toHaveBeenCalledWith(expect.anything(), PET_ID, values)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/')
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/settings')
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/settings/prescriptions')
  })

  it('rejects invalid input before touching the database', async () => {
    const result = await createPrescriptionAction(IDLE, {
      ...values,
      endDate: '2026-10-01'
    })
    expect(result.status).toBe('error')
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('asks to log in again when the session expired', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } })
    const result = await createPrescriptionAction(IDLE, values)
    expect(result).toEqual({ status: 'error', message: '登入狀態已過期，請重新登入' })
  })

  it('hides database errors from the browser', async () => {
    mocks.create.mockRejectedValue(new Error('relation "prescriptions" violates check'))
    const result = await createPrescriptionAction(IDLE, values)
    expect(result).toEqual({ status: 'error', message: '新增失敗，請稍後再試' })
  })
})

describe('updatePrescriptionAction', () => {
  it('updates by id', async () => {
    const result = await updatePrescriptionAction(IDLE, { id: RECORD_ID, values })
    expect(result.status).toBe('success')
    expect(mocks.update).toHaveBeenCalledWith(expect.anything(), RECORD_ID, values)
  })

  it('rejects a malformed id', async () => {
    const result = await updatePrescriptionAction(IDLE, { id: 'not-a-uuid', values })
    expect(result.status).toBe('error')
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('shows the not-found message when RLS hides the item', async () => {
    mocks.update.mockRejectedValue(new PrescriptionNotFoundError())
    const result = await updatePrescriptionAction(IDLE, { id: RECORD_ID, values })
    expect(result.message).toBe(new PrescriptionNotFoundError().message)
  })
})

describe('deletePrescriptionAction', () => {
  it('deletes by id and refreshes settings', async () => {
    const result = await deletePrescriptionAction(IDLE, RECORD_ID)
    expect(result.status).toBe('success')
    expect(mocks.remove).toHaveBeenCalledWith(expect.anything(), RECORD_ID)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/settings/prescriptions')
  })

  it('rejects a malformed id', async () => {
    const result = await deletePrescriptionAction(IDLE, 'x')
    expect(result.status).toBe('error')
    expect(mocks.remove).not.toHaveBeenCalled()
  })
})
