import { Skeleton } from '@/components/ui/skeleton'

// 醫囑與用藥的清單、新增、編輯頁共用：沒有這個檔案時會沿用設定頁的骨架（貓咪資料卡＋分組），
// 載入完成時版面會明顯跳動。畫成「頁首＋一組清單」
export default function PrescriptionsLoading() {
  return (
    <div className="space-y-4">
      <div className="mb-5 flex items-center justify-between">
        <Skeleton className="size-10 rounded-full" />
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-8 w-12" />
      </div>
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-20" />
      <div className="overflow-hidden rounded-2xl border bg-card">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="space-y-2 border-b px-4 py-3 last:border-b-0">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
        ))}
      </div>
    </div>
  )
}
