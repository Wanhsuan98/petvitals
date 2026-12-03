// 底部導航列的分頁高亮：子頁面（例如 /records/kidney、/settings/reminders）也要亮起所屬分頁。
// 首頁 '/' 是所有路徑的開頭，只比對完全相同
export function isTabActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}
