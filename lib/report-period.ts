import { RECORDS_PERIOD_LABELS, type RecordsPeriod } from '@/lib/records-period'

// 回診報告的資料範圍（ADR-014）。沿用紀錄頁的時間篩選規則（getPeriodStartDate），
// 但只提供三個選項、預設近 1 年：回診報告看的是較長的走向，近 3 個月通常太短
export const REPORT_PERIODS = ['6m', '1y', 'all'] as const satisfies readonly RecordsPeriod[]
export type ReportPeriod = (typeof REPORT_PERIODS)[number]

export const DEFAULT_REPORT_PERIOD: ReportPeriod = '1y'

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  '6m': RECORDS_PERIOD_LABELS['6m'],
  '1y': RECORDS_PERIOD_LABELS['1y'],
  all: RECORDS_PERIOD_LABELS.all
}

function isReportPeriod(value: unknown): value is ReportPeriod {
  return typeof value === 'string' && (REPORT_PERIODS as readonly string[]).includes(value)
}

// 網址沒有帶、帶了多個值或不合法的值（使用者手改網址）一律回到預設值，不報錯
export function parseReportPeriod(value: string | string[] | null | undefined): ReportPeriod {
  return isReportPeriod(value) ? value : DEFAULT_REPORT_PERIOD
}

// 選「近 6 個月」「近 1 年」時，血檢表格只列最近幾份，走向交給趨勢圖。
// 選「全部」時列出全部，表格可以跨頁（使用者明確要完整歷史）
export const REPORT_TABLE_LIMIT = 10

// tests 由舊到新排列。回傳要列在表格的檢驗（仍由舊到新）與沒列出的份數
export function selectReportTableRows<T>(
  tests: readonly T[],
  period: ReportPeriod
): { rows: T[]; omittedCount: number } {
  if (period === 'all' || tests.length <= REPORT_TABLE_LIMIT) {
    return { rows: [...tests], omittedCount: 0 }
  }
  return {
    rows: tests.slice(-REPORT_TABLE_LIMIT),
    omittedCount: tests.length - REPORT_TABLE_LIMIT
  }
}
