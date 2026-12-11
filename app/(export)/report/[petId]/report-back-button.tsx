'use client'

import { ChevronLeft } from 'lucide-react'
import { useRouter } from 'next/navigation'

import { cn } from '@/lib/utils'

// PWA 以 standalone 開啟時沒有瀏覽器返回鍵，報告頁又不在底部 Tab 版面內。
// 從首頁或紀錄頁進來都回到原本的頁面；直接開網址（沒有上一頁）才回紀錄頁。
// 外觀對齊其他子頁的 components/page-header.tsx（圓形返回箭頭）；那裡用固定網址的 Link，
// 這裡要依來源頁返回，所以另外寫成按鈕。
// isPlaceholder：載入中骨架用，畫成跟其他頁骨架一樣的灰色圓形，但仍然可以點。
// 報告頁沒有底部 Tab，返回鍵若只是不能點的骨架，報告載完前就沒有任何方式離開
export function ReportBackButton({ isPlaceholder = false }: { isPlaceholder?: boolean }) {
  const router = useRouter()

  return (
    <button
      type="button"
      aria-label="返回"
      onClick={() => {
        if (window.history.length > 1) router.back()
        else router.push('/records')
      }}
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-full',
        isPlaceholder
          ? 'animate-pulse bg-muted'
          : 'bg-card text-foreground shadow-sm transition-colors hover:bg-secondary'
      )}
    >
      {!isPlaceholder && <ChevronLeft className="size-5" aria-hidden="true" />}
    </button>
  )
}
