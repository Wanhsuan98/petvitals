import { parseRecordsPeriod, type RecordsPeriod } from '@/lib/records-period'

// 血檢報告內頁是從哪一頁點進來的（ADR-012）：返回、編輯後儲存、刪除後都回到那一頁，
// 腎指標、血磷詳細頁連時間篩選一起保留。只接受固定的值，網址被改過時回到血檢報告清單
const ORIGIN_HREFS = {
  kidney: '/records/kidney',
  phosphorus: '/records/phosphorus'
} as const

export type ReportOrigin = keyof typeof ORIGIN_HREFS

export interface ReportContext {
  from: ReportOrigin
  range: RecordsPeriod
}

const BLOOD_TESTS_HREF = '/records/blood-tests'

function isReportOrigin(value: unknown): value is ReportOrigin {
  return typeof value === 'string' && Object.hasOwn(ORIGIN_HREFS, value)
}

export function parseReportContext(params: {
  from?: string | string[]
  range?: string | string[]
}): ReportContext | null {
  if (!isReportOrigin(params.from)) return null
  return {
    from: params.from,
    range: parseRecordsPeriod(typeof params.range === 'string' ? params.range : null)
  }
}

// 接在報告內頁與編輯頁網址後面的查詢字串，從血檢報告清單進來時是空字串
export function toReportQuery(context: ReportContext | null): string {
  return context ? `?from=${context.from}&range=${context.range}` : ''
}

export function reportHref(id: string, context: ReportContext | null): string {
  return `/records/${id}${toReportQuery(context)}`
}

export function reportBackHref(context: ReportContext | null): string {
  return context ? `${ORIGIN_HREFS[context.from]}?range=${context.range}` : BLOOD_TESTS_HREF
}
