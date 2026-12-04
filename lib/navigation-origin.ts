import { parseRecordsPeriod, type RecordsPeriod } from '@/lib/records-period'

// 有多個入口的頁面記住「從哪裡來」（ADR-016）：返回、儲存後都回到原本那一頁，
// 不是固定回到某個上一層。網址上帶 ?from=，只接受下面這幾個固定的值，
// 被改過或沒帶時回到該頁預設的上一層。血檢報告內頁另有 report-origin.ts（ADR-012），規則相同

const ORIGIN_HREFS = {
  home: '/',
  records: '/records',
  'blood-tests': '/records/blood-tests',
  kidney: '/records/kidney',
  phosphorus: '/records/phosphorus',
  analytes: '/records/analytes',
  settings: '/settings',
  notifications: '/notifications'
} as const

export type NavigationOrigin = keyof typeof ORIGIN_HREFS

// 這幾頁有時間篩選，回去時連篩選一起保留。其他血檢項目選的項目不保留，回去時選第一個有紀錄的項目
const ORIGINS_WITH_RANGE: ReadonlySet<NavigationOrigin> = new Set([
  'kidney',
  'phosphorus',
  'analytes'
])

export interface OriginContext {
  from: NavigationOrigin
  range?: RecordsPeriod
}

export interface OriginParams {
  from?: string | string[]
  range?: string | string[]
}

// allowed 是這一頁實際有的入口；不在清單內的值（包含手改網址）一律當成沒帶
export function parseOrigin(
  params: OriginParams,
  allowed: readonly NavigationOrigin[]
): OriginContext | null {
  const { from } = params
  if (typeof from !== 'string') return null
  const origin = allowed.find((option) => option === from)
  if (origin === undefined) return null
  if (!ORIGINS_WITH_RANGE.has(origin)) return { from: origin }
  return {
    from: origin,
    range: parseRecordsPeriod(typeof params.range === 'string' ? params.range : null)
  }
}

export function originQuery(context: OriginContext | null): string {
  if (!context) return ''
  return context.range ? `?from=${context.from}&range=${context.range}` : `?from=${context.from}`
}

// 在連結上帶入來源；查詢字串要放在 #錨點 之前
export function withOrigin(path: string, context: OriginContext | null): string {
  const query = originQuery(context)
  if (!query) return path
  const hashIndex = path.indexOf('#')
  return hashIndex === -1
    ? `${path}${query}`
    : `${path.slice(0, hashIndex)}${query}${path.slice(hashIndex)}`
}

export function originBackHref(context: OriginContext | null, fallback: string): string {
  if (!context) return fallback
  const href = ORIGIN_HREFS[context.from]
  return context.range ? `${href}?range=${context.range}` : href
}
