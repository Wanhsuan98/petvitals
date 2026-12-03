'use client'

import { useEffect, useRef, useState, useTransition } from 'react'

import { Button } from '@/components/ui/button'
import { OFFLINE_DELETE_MESSAGE, UNCERTAIN_DELETE_MESSAGE } from '@/lib/network-error'

type DeleteResult = { status: 'idle' | 'error' | 'success'; message?: string }

// 刪除是不可復原的醫療紀錄操作：第一次點擊只展開確認，再按一次「確定刪除」才會真的送出。
// onDeleted 在刪除成功後呼叫，例如在編輯頁或報告內頁刪除後回到清單（這一頁已經沒有內容可看）
export function ConfirmDeleteButton({
  itemLabel,
  onDelete,
  onDeleted
}: {
  itemLabel: string
  onDelete: () => Promise<DeleteResult>
  onDeleted?: () => void
}) {
  const [isConfirming, setIsConfirming] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  // 「刪除」按鈕在展開確認後會消失，焦點若不手動移走會掉回頁面開頭，
  // 鍵盤與螢幕閱讀器使用者會失去位置；移到較安全的「取消」
  useEffect(() => {
    if (isConfirming) cancelButtonRef.current?.focus()
  }, [isConfirming])

  function handleConfirm() {
    setErrorMessage(null)
    if (!navigator.onLine) {
      setErrorMessage(OFFLINE_DELETE_MESSAGE)
      return
    }
    startTransition(async () => {
      // 網路中斷時 Server Action 會 reject，沒接住的話整頁會換成錯誤畫面
      let result: DeleteResult
      try {
        result = await onDelete()
      } catch (error) {
        console.error('[network] 刪除失敗', error)
        result = { status: 'error', message: UNCERTAIN_DELETE_MESSAGE }
      }
      if (result.status === 'error') {
        setErrorMessage(result.message ?? '刪除失敗，請稍後再試')
        return
      }
      setIsConfirming(false)
      onDeleted?.()
    })
  }

  if (!isConfirming) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="text-destructive"
        aria-label={`刪除 ${itemLabel}`}
        onClick={() => setIsConfirming(true)}
      >
        刪除
      </Button>
    )
  }

  // 確認區塊自成一列（basis-full），有外框與底色，不會和旁邊的「編輯」擠在同一行、看起來像同一組操作
  return (
    <div className="basis-full space-y-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
      <p role="alert" className="text-sm text-destructive">
        {errorMessage ?? `確定要刪除 ${itemLabel}嗎？刪除後無法復原。`}
      </p>
      <div className="flex justify-end gap-2">
        <Button
          ref={cancelButtonRef}
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => {
            setErrorMessage(null)
            setIsConfirming(false)
          }}
        >
          取消
        </Button>
        {/* 不可復原的最終操作用實心紅色，和「取消」明顯區分；共用的 destructive 樣式是淺色底。
            顏色見 globals.css 的 --destructive-strong（對比度符合 WCAG AA） */}
        <Button
          type="button"
          variant="destructive"
          size="sm"
          className="bg-destructive-strong text-destructive-strong-foreground hover:bg-destructive-strong/90 dark:bg-destructive-strong dark:hover:bg-destructive-strong/90"
          disabled={isPending}
          onClick={handleConfirm}
        >
          {isPending ? '刪除中…' : '確定刪除'}
        </Button>
      </div>
    </div>
  )
}
