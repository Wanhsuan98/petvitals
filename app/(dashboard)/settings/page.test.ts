import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CatProfileSchema } from '@/lib/schemas'

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getCatProfile: vi.fn(),
  listPendingInvitations: vi.fn(),
  listPrescriptions: vi.fn()
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser } })
}))
vi.mock('@/lib/data/cat-profile', () => ({ getCatProfile: mocks.getCatProfile }))
vi.mock('@/lib/data/pet-caregivers', () => ({
  listPendingInvitationsForUser: mocks.listPendingInvitations
}))
vi.mock('@/lib/data/prescriptions', () => ({ listPrescriptions: mocks.listPrescriptions }))
// 互動元件與這裡要驗證的分組清單無關
vi.mock('./cat-profile-form', () => ({ CatProfileForm: () => null }))
vi.mock('./sign-out-button', () => ({ SignOutButton: () => null }))
vi.mock('@/components/pending-invitations-section', () => ({
  PendingInvitationsSection: () => null
}))

import SettingsPage from './page'

const userId = '00000000-0000-4000-8000-000000000001'
const catProfile = CatProfileSchema.parse({
  id: '00000000-0000-4000-8000-000000000002',
  ownerId: userId,
  name: '小橘',
  birthYear: 2019,
  targetWeightKg: 4.2
})

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getUser.mockResolvedValue({ data: { user: { id: userId, email: 'owner@example.com' } } })
  mocks.getCatProfile.mockResolvedValue(catProfile)
  mocks.listPendingInvitations.mockResolvedValue([])
  mocks.listPrescriptions.mockResolvedValue([])
})

describe('settings page', () => {
  it('groups care entries and remembers where the notification and service links came from', async () => {
    mocks.listPrescriptions.mockResolvedValue([
      { id: 'a', petId: catProfile.id, name: '降磷劑', kind: 'MEDICATION' },
      { id: 'b', petId: catProfile.id, name: '舊藥', kind: 'MEDICATION', endDate: '2020-01-01' }
    ])
    const html = renderToStaticMarkup(await SettingsPage())
    expect(html).toContain('照護')
    expect(html).toContain('使用中 1 項')
    expect(html).toContain('href="/settings/caregivers"')
    expect(html).toContain('href="/notifications?from=settings"')
    expect(html).toContain('href="/service?from=settings#medical-disclaimer"')
  })

  it('keeps working without the count when the medication list cannot be read', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listPrescriptions.mockRejectedValue(new Error('relation does not exist'))
    const html = renderToStaticMarkup(await SettingsPage())
    expect(html).toContain('醫囑與用藥')
    expect(html).not.toContain('使用中')
    expect(html).toContain('帳號')
    expect(consoleError).toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
