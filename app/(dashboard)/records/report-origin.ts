import { isOtherTrendAnalyte, type OtherTrendAnalyte } from '@/lib/analyte-trends'
import { parseRecordsPeriod, type RecordsPeriod } from '@/lib/records-period'

// 血檢報告內頁是從哪一頁點進來的（ADR-012）：返回、編輯後儲存、刪除後都回到那一頁，
// 腎指標、血磷、其他血檢項目詳細頁連時間篩選一起保留，其他血檢項目再加上選的項目（ADR-017）。
// 只接受固定的值，網址被改過時回到血檢報告清單
const ORIGIN_HREFS = {
  kidney: '/records/kidney',
  phosphorus: '/records/phosphorus',
  analytes: '/records/analytes'
} as const

export type ReportOrigin = keyof typeof ORIGIN_HREFS

export interface ReportContext {
  from: ReportOrigin
  range: RecordsPeriod
  // 只有從其他血檢項目詳細頁進來時才有
  item?: OtherTrendAnalyte
}

const BLOOD_TESTS_HREF = '/records/blood-tests'

function isReportOrigin(value: unknown): value is ReportOrigin {
  return typeof value === 'string' && Object.hasOwn(ORIGIN_HREFS, value)
}

export function parseReportContext(params: {
  from?: string | string[]
  range?: string | string[]
  item?: string | string[]
}): ReportContext | null {
  if (!isReportOrigin(params.from)) return null
  const range = parseRecordsPeriod(typeof params.range === 'string' ? params.range : null)
  if (params.from === 'analytes' && isOtherTrendAnalyte(params.item)) {
    return { from: params.from, range, item: params.item }
  }
  return { from: params.from, range }
}

function contextQuery(context: ReportContext): string {
  return context.item ? `range=${context.range}&item=${context.item}` : `range=${context.range}`
}

// 接在報告內頁與編輯頁網址後面的查詢字串，從血檢報告清單進來時是空字串
export function toReportQuery(context: ReportContext | null): string {
  return context ? `?from=${context.from}&${contextQuery(context)}` : ''
}

export function reportHref(id: string, context: ReportContext | null): string {
  return `/records/${id}${toReportQuery(context)}`
}

export function reportBackHref(context: ReportContext | null): string {
  return context ? `${ORIGIN_HREFS[context.from]}?${contextQuery(context)}` : BLOOD_TESTS_HREF
}
