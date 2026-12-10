'use client'

import { useRouter } from 'next/navigation'

// PWA 以 standalone 開啟時沒有瀏覽器返回鍵，報告頁又不在底部 Tab 版面內。
// 從首頁或紀錄頁進來都回到原本的頁面；直接開網址（沒有上一頁）才回紀錄頁。
// 載入中骨架也要放同一顆，否則報告載完前使用者沒有任何方式離開
export function ReportBackButton() {
  const router = useRouter()

  return (
    <button
      type="button"
      onClick={() => {
        if (window.history.length > 1) router.back()
        else router.push('/records')
      }}
      className="text-sm font-medium text-primary underline-offset-4 hover:underline active:opacity-70"
    >
      ← 返回
    </button>
  )
}
