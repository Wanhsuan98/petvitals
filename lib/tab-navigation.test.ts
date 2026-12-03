import { describe, expect, it } from 'vitest'

import { isTabActive } from './tab-navigation'

describe('isTabActive', () => {
  it('首頁只在完全相同時亮起', () => {
    expect(isTabActive('/', '/')).toBe(true)
    expect(isTabActive('/records', '/')).toBe(false)
  })

  it('子頁面亮起所屬分頁', () => {
    expect(isTabActive('/records', '/records')).toBe(true)
    expect(isTabActive('/records/kidney', '/records')).toBe(true)
    expect(isTabActive('/settings/reminders', '/settings')).toBe(true)
    expect(isTabActive('/log/abc/edit', '/log')).toBe(true)
  })

  it('不會因為字首相同而誤判', () => {
    expect(isTabActive('/recordsx', '/records')).toBe(false)
    expect(isTabActive('/notifications', '/log')).toBe(false)
  })
})
