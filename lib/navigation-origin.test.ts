import { describe, expect, it } from 'vitest'

import { originBackHref, originQuery, parseOrigin, withOrigin } from './navigation-origin'

describe('parseOrigin', () => {
  it('accepts only the entries the page allows', () => {
    expect(parseOrigin({ from: 'home' }, ['home'])).toEqual({ from: 'home' })
    expect(parseOrigin({ from: 'settings' }, ['home'])).toBeNull()
    expect(parseOrigin({ from: 'https://evil.example' }, ['home'])).toBeNull()
    expect(parseOrigin({ from: ['home', 'home'] }, ['home'])).toBeNull()
    expect(parseOrigin({}, ['home'])).toBeNull()
  })

  it('keeps a valid range only for pages that have a period filter', () => {
    expect(parseOrigin({ from: 'kidney', range: '1y' }, ['kidney'])).toEqual({
      from: 'kidney',
      range: '1y'
    })
    // 不合法的篩選值回到紀錄頁的預設值
    expect(parseOrigin({ from: 'phosphorus', range: 'x' }, ['phosphorus'])).toEqual({
      from: 'phosphorus',
      range: '6m'
    })
    expect(parseOrigin({ from: 'home', range: '1y' }, ['home'])).toEqual({ from: 'home' })
  })
})

describe('links and back targets', () => {
  it('builds the query and the back link', () => {
    expect(originQuery(null)).toBe('')
    expect(originQuery({ from: 'kidney', range: '3m' })).toBe('?from=kidney&range=3m')
    expect(originBackHref({ from: 'kidney', range: '3m' }, '/x')).toBe('/records/kidney?range=3m')
    expect(originBackHref({ from: 'home' }, '/x')).toBe('/')
    expect(originBackHref(null, '/records')).toBe('/records')
  })

  it('puts the query before the hash', () => {
    expect(withOrigin('/service#medical-disclaimer', { from: 'settings' })).toBe(
      '/service?from=settings#medical-disclaimer'
    )
    expect(withOrigin('/records/new', null)).toBe('/records/new')
  })
})
