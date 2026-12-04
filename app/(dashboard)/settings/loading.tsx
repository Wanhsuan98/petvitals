import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

// 和設定頁的分組清單（ADR-015）相同的版面：貓咪資料、兩個分組、帳號，載入完成時畫面不會跳動
function GroupSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2">
      <Skeleton className="ml-1 h-3 w-12" />
      <div className="overflow-hidden rounded-2xl bg-card shadow-(--card-shadow)">
        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className="flex min-h-14 items-center gap-3 border-b px-4 py-3 last:border-b-0"
          >
            <Skeleton className="size-9 rounded-xl" />
            <Skeleton className="h-4 w-28" />
          </div>
        ))}
      </div>
    </div>
  )
}

export default function SettingsPageLoading() {
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-20" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>

      <GroupSkeleton rows={3} />
      <GroupSkeleton rows={2} />

      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-16" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-10 w-20" />
        </CardContent>
      </Card>
    </div>
  )
}
