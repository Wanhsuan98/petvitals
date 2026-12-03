'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ClipboardCheck, FileText, House, Settings } from 'lucide-react'

import { isTabActive } from '@/lib/tab-navigation'
import { cn } from '@/lib/utils'

// 底部手機導航列 (Tab Bar: 首頁 / 打卡 / 紀錄 / 設定)。
// 「紀錄」是紀錄摘要與各類詳細頁；回診 A4 報告是另一個頁面，入口在首頁卡片與紀錄頁右上角
const TABS = [
  { href: '/', label: '首頁', icon: House },
  { href: '/log', label: '打卡', icon: ClipboardCheck },
  { href: '/records', label: '紀錄', icon: FileText },
  { href: '/settings', label: '設定', icon: Settings }
] as const

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  return (
    <div className="flex min-h-dvh flex-col">
      {/* iOS 26 起，加入主畫面的 App 會在狀態列下方畫一層模糊（scroll edge effect），停在頁面最上面時
          也會蓋到標題。WebKit 只在「畫面頂端中央有固定、不透明、幾乎全寬的元素」時改用它的顏色填色、
          不畫模糊，網頁沒有其他開關（見 https://github.com/rexdotsh/ios-pwa-top-blur）。
          高度 16px 剛好蓋在 main 原本的上方留白（p-4）上，版面不變；底色用頁面背景，不能半透明 */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-40 h-4 bg-background" />
      <main className="flex-1 p-4 pb-24">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 flex gap-1 border-t bg-background/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm">
        {TABS.map((tab) => {
          const isActive = isTabActive(pathname, tab.href)
          const Icon = tab.icon
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-xs transition-colors',
                isActive ? 'font-semibold text-primary' : 'text-muted-foreground'
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-0 left-1/2 h-1 w-8 -translate-x-1/2 rounded-full bg-primary transition-opacity',
                  isActive ? 'opacity-100' : 'opacity-0'
                )}
              />
              <Icon className="size-5" aria-hidden="true" />
              {tab.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
