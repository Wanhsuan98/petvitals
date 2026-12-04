import { revalidatePath } from 'next/cache'

// 紀錄區的所有頁面（摘要頁、各詳細頁、報告內頁）。寫入血檢、血壓、尿檢、照護紀錄或貓咪設定後都要刷新，
// 否則回到詳細頁會看到舊資料。revalidatePath('/records') 只刷新摘要頁這一頁（ADR-012）
const RECORDS_PAGES = [
  '/records',
  '/records/kidney',
  '/records/phosphorus',
  '/records/analytes',
  '/records/weight',
  '/records/blood-pressure',
  '/records/urine-tests',
  '/records/blood-tests'
] as const

export function revalidateRecordsPages(): void {
  for (const path of RECORDS_PAGES) revalidatePath(path)
  // 血檢報告內頁是動態路由，用路由樣式加 'page' 一次刷新所有報告
  revalidatePath('/records/[id]', 'page')
}
