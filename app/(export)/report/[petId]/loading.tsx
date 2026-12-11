import { Skeleton } from '@/components/ui/skeleton'

import { ReportBackButton } from './report-back-button'

// 報告頁是動態路由，要讀六種資料才畫得出來。沒有這個檔案時 Next.js 不會預先載入，點連結後
// 畫面毫無反應、要等伺服器整頁畫完才切換，使用者會以為沒點到而一直重按。
// 有了它，點下去會立刻切到骨架畫面；版面對齊 report-view 的標題列與上半部重點區
export default function ReportLoading() {
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6" aria-busy="true">
      <div className="flex items-center justify-between gap-3">
        {/* 全部跟其他頁一樣畫成骨架；返回鍵的骨架仍可點（見 report-back-button.tsx） */}
        <ReportBackButton isPlaceholder />
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-8 w-28" />
      </div>
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-40 w-full rounded-lg" />
      <Skeleton className="h-24 w-full rounded-lg" />
      <Skeleton className="h-64 w-full rounded-lg" />
    </div>
  )
}
