import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BloodTest } from '@/lib/schemas'

type QueryResult = { data: unknown; error: { message: string } | null }

const mocks = vi.hoisted(() => ({
  getUser: vi.fn<() => Promise<{ data: { user: { id: string } | null } }>>(),
  revalidatePath: vi.fn(),
  result: { data: null, error: null } as QueryResult,
  rpcCalls: [] as { name: string; params: Record<string, unknown> }[],
  // 編輯前資料庫裡的紀錄（getBloodTest 的回傳值）；null 代表已刪除或沒有權限
  original: null as BloodTest | null
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const builder = {
      eq: () => builder,
      select: () => Promise.resolve(mocks.result)
    }
    return {
      auth: { getUser: mocks.getUser },
      rpc: (name: string, params: Record<string, unknown>) => {
        mocks.rpcCalls.push({ name, params })
        return Promise.resolve(mocks.result)
      },
      from: () => ({ delete: () => builder })
    }
  }
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('@/lib/data/blood-tests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/data/blood-tests')>()),
  getBloodTest: async () => mocks.original
}))

import { deleteBloodTestAction, updateBloodTestAction } from './actions'

const recordId = '00000000-0000-4000-8000-000000000001'
const petId = '00000000-0000-4000-8000-000000000002'
// 只驗了肌酸酐和血磷：其他項目「未測」也能存（ADR-011）
const payload = {
  test: {
    testDate: '2026-10-10',
    results: [
      { analyte: 'CREA' as const, value: 2.1, source: 'MANUAL' as const },
      { analyte: 'PHOS' as const, value: 4.4, source: 'MANUAL' as const }
    ]
  },
  hasConfirmedReport: false
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.rpcCalls = []
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
  mocks.result = { data: recordId, error: null }
  mocks.original = { id: recordId, petId, testDate: '2026-10-10', results: [] }
})

describe('updateBloodTestAction', () => {
  it('saves a partial test through save_blood_test without a pet id', async () => {
    const result = await updateBloodTestAction({ status: 'idle' }, { id: recordId, payload })
    expect(result.status).toBe('success')
    expect(mocks.rpcCalls).toHaveLength(1)
    const { name, params } = mocks.rpcCalls[0]
    expect(name).toBe('save_blood_test')
    expect(params.p_id).toBe(recordId)
    expect(params.p_pet_id).toBeNull()
    expect(params.p_results).toEqual([
      expect.objectContaining({ analyte: 'CREA', value: 2.1, source: 'MANUAL', raw_unit: null }),
      expect.objectContaining({ analyte: 'PHOS', value: 4.4, source: 'MANUAL' })
    ])
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/records')
  })

  it('reports not found when the record cannot be read before saving', async () => {
    mocks.original = null
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await updateBloodTestAction({ status: 'idle' }, { id: recordId, payload })
    expect(result).toEqual({
      status: 'error',
      message: '找不到這筆血檢紀錄，可能已被刪除或沒有權限，請重新整理頁面'
    })
    expect(mocks.rpcCalls).toHaveLength(0)
    consoleError.mockRestore()
  })

  it('reports not found when RLS filters the row out instead of claiming success', async () => {
    mocks.result = { data: null, error: { message: 'BLOOD_TEST_NOT_FOUND' } }
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = await updateBloodTestAction({ status: 'idle' }, { id: recordId, payload })
    expect(result).toEqual({
      status: 'error',
      message: '找不到這筆血檢紀錄，可能已被刪除或沒有權限，請重新整理頁面'
    })
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('rejects a test with no results before touching the database', async () => {
    const result = await updateBloodTestAction(
      { status: 'idle' },
      { id: recordId, payload: { ...payload, test: { ...payload.test, results: [] } } }
    )
    expect(result.status).toBe('error')
    expect(mocks.rpcCalls).toHaveLength(0)
  })

  it('requires confirmation when AI-extracted values are saved', async () => {
    const aiPayload = {
      test: {
        ...payload.test,
        results: [{ analyte: 'PHOS' as const, value: 4.4, source: 'AI_EXTRACTED' as const }]
      },
      hasConfirmedReport: false
    }
    const result = await updateBloodTestAction(
      { status: 'idle' },
      { id: recordId, payload: aiPayload }
    )
    expect(result.status).toBe('error')
    expect(mocks.rpcCalls).toHaveLength(0)

    const confirmed = await updateBloodTestAction(
      { status: 'idle' },
      { id: recordId, payload: { ...aiPayload, hasConfirmedReport: true } }
    )
    expect(confirmed.status).toBe('success')
  })

  it('does not ask again for unchanged AI values confirmed when the record was created', async () => {
    const aiResult = { analyte: 'PHOS' as const, value: 4.4, source: 'AI_EXTRACTED' as const }
    mocks.original = { id: recordId, petId, testDate: '2026-10-10', results: [aiResult] }
    const result = await updateBloodTestAction(
      { status: 'idle' },
      {
        id: recordId,
        payload: { test: { ...payload.test, results: [aiResult] }, hasConfirmedReport: false }
      }
    )
    expect(result.status).toBe('success')
  })

  it('rejects invalid input before touching the database', async () => {
    const result = await updateBloodTestAction({ status: 'idle' }, { id: 'not-a-uuid', payload })
    expect(result.status).toBe('error')
    expect(mocks.rpcCalls).toHaveLength(0)
  })

  it('requires a logged-in user', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } })
    const result = await updateBloodTestAction({ status: 'idle' }, { id: recordId, payload })
    expect(result.status).toBe('error')
    expect(mocks.rpcCalls).toHaveLength(0)
  })
})

describe('deleteBloodTestAction', () => {
  it('deletes and refreshes the records page', async () => {
    mocks.result = { data: [{ id: recordId }], error: null }
    const result = await deleteBloodTestAction({ status: 'idle' }, recordId)
    expect(result.status).toBe('success')
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/records')
  })

  it('reports not found when nothing was deleted', async () => {
    mocks.result = { data: [], error: null }
    const result = await deleteBloodTestAction({ status: 'idle' }, recordId)
    expect(result.status).toBe('error')
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it('hides raw database errors from the client but keeps them in the server log', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.result = { data: null, error: { message: 'permission denied for table blood_tests' } }
    const result = await deleteBloodTestAction({ status: 'idle' }, recordId)
    expect(result).toEqual({ status: 'error', message: '刪除失敗，請稍後再試' })
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
