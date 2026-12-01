'use client'

import { Dialog } from '@base-ui/react/dialog'
import { Drawer } from '@base-ui/react/drawer'
import { useState, useSyncExternalStore, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import {
  RESULT_DETAIL_FIELDS,
  ResultDetailsSchema,
  type ResultDetailField,
  type ResultDetails
} from './blood-test-form-results'

// 「報告原始資料」的編輯面板：手機從底部滑出（可往下滑關閉），桌機是置中對話框。
// 面板內是一份草稿，按「完成」驗證通過才寫回表單；取消、點背景、往下滑都不改動
// （使用者決定，2026-12-01）

const DESKTOP_QUERY = '(min-width: 640px)'

function subscribeDesktop(onChange: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

// 面板只在使用者點擊後才打開，那時一定已經在瀏覽器上，伺服器端的值不會被用到
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false
  )
}

const FIELD_LABELS: Record<ResultDetailField, string> = {
  rawValueText: '報告上的寫法',
  rawUnit: '報告上的單位',
  referenceRangeText: '檢驗室參考區間',
  instrument: '儀器',
  measuredAt: '檢驗時間'
}

type FieldErrors = Partial<Record<ResultDetailField, string>>

function DetailsFields({
  title,
  unit,
  sharedInstrument,
  initial,
  onDone,
  renderTitle,
  renderDescription,
  renderCancel
}: {
  title: string
  unit: string
  sharedInstrument: string
  initial: ResultDetails
  onDone: (details: ResultDetails) => void
  renderTitle: (children: ReactNode) => ReactNode
  renderDescription: (children: ReactNode) => ReactNode
  renderCancel: (children: ReactNode) => ReactNode
}) {
  // 每次打開都從表單目前的值開始；面板關閉時這個元件會卸載，草稿跟著丟掉
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<FieldErrors>({})

  const placeholders: Record<ResultDetailField, string> = {
    rawValueText: '例：<0.2、4.6 H',
    rawUnit: `例：${unit}`,
    referenceRangeText: '例：3.1-7.5',
    instrument: sharedInstrument.trim()
      ? `留白時套用上方（${sharedInstrument.trim()}）`
      : '例：IDEXX Catalyst One',
    measuredAt: ''
  }

  function handleDone() {
    const parsed = ResultDetailsSchema.safeParse(draft)
    if (!parsed.success) {
      const next: FieldErrors = {}
      for (const issue of parsed.error.issues) {
        const [field] = issue.path
        if (typeof field === 'string' && field in FIELD_LABELS && !(field in next)) {
          next[field as ResultDetailField] = issue.message
        }
      }
      setErrors(next)
      return
    }
    onDone(parsed.data)
  }

  return (
    <>
      <div className="space-y-1 px-5 pt-1">
        {renderTitle(title)}
        {renderDescription(
          '照報告上的內容填寫，供日後核對。數值請填在表單的數值欄位；報告寫「<0.2」這類沒辦法換成數字的結果，數值留白、只填寫法即可。'
        )}
      </div>
      {/* 輸入區不接受滑動關閉，避免選取文字或捲動時把面板拉下去 */}
      <div data-base-ui-swipe-ignore className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {RESULT_DETAIL_FIELDS.map((field) => {
          const id = `details-${field}`
          const error = errors[field]
          return (
            <div key={field} className="space-y-1.5">
              <Label htmlFor={id}>{FIELD_LABELS[field]}</Label>
              <Input
                id={id}
                type={field === 'measuredAt' ? 'datetime-local' : 'text'}
                placeholder={placeholders[field]}
                value={draft[field]}
                aria-invalid={!!error}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => {
                  const { value } = event.target
                  setDraft((current) => ({ ...current, [field]: value }))
                  if (error) {
                    setErrors((current) => {
                      const next = { ...current }
                      delete next[field]
                      return next
                    })
                  }
                }}
              />
              {error && (
                <p id={`${id}-error`} className="text-xs text-destructive">
                  {error}
                </p>
              )}
            </div>
          )
        })}
      </div>
      <div className="flex gap-3 border-t px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom)+var(--drawer-keyboard-inset,0px))]">
        {renderCancel('取消')}
        <Button type="button" className="flex-1" onClick={handleDone}>
          完成
        </Button>
      </div>
    </>
  )
}

const CANCEL_BUTTON_CLASS =
  'inline-flex h-9 flex-1 items-center justify-center rounded-lg border text-sm font-medium'

export function ResultDetailsSheet({
  open,
  onOpenChange,
  title,
  unit,
  sharedInstrument,
  initial,
  onDone
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  unit: string
  sharedInstrument: string
  initial: ResultDetails
  onDone: (details: ResultDetails) => void
}) {
  const isDesktop = useIsDesktop()
  const fieldsProps = { title, unit, sharedInstrument, initial, onDone }

  if (isDesktop) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
          <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl bg-popover pt-5 text-popover-foreground shadow-xl ring-1 ring-foreground/10 transition-[opacity,scale] duration-200 outline-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            <DetailsFields
              {...fieldsProps}
              renderTitle={(children) => (
                <Dialog.Title className="text-base font-semibold">{children}</Dialog.Title>
              )}
              renderDescription={(children) => (
                <Dialog.Description className="text-xs leading-relaxed text-muted-foreground">
                  {children}
                </Dialog.Description>
              )}
              renderCancel={(children) => (
                <Dialog.Close className={CANCEL_BUTTON_CLASS}>{children}</Dialog.Close>
              )}
            />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.VirtualKeyboardProvider>
        <Drawer.Portal>
          <Drawer.Backdrop className="fixed inset-0 z-50 bg-black/40 opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-300 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
          <Drawer.Viewport className="fixed inset-0 z-50 flex items-end justify-center">
            <Drawer.Popup className="flex max-h-[85dvh] w-full flex-col rounded-t-2xl bg-popover text-popover-foreground shadow-xl ring-1 ring-foreground/10 transition-transform duration-300 ease-out outline-none [transform:translateY(var(--drawer-swipe-movement-y,0px))] data-[ending-style]:[transform:translateY(100%)] data-[starting-style]:[transform:translateY(100%)] data-[swiping]:duration-0">
              <div
                aria-hidden="true"
                className="mx-auto mt-2.5 mb-2 h-1.5 w-10 rounded-full bg-muted-foreground/30"
              />
              <Drawer.Content className="flex min-h-0 flex-1 flex-col">
                <DetailsFields
                  {...fieldsProps}
                  renderTitle={(children) => (
                    <Drawer.Title className="text-base font-semibold">{children}</Drawer.Title>
                  )}
                  renderDescription={(children) => (
                    <Drawer.Description className="text-xs leading-relaxed text-muted-foreground">
                      {children}
                    </Drawer.Description>
                  )}
                  renderCancel={(children) => (
                    <Drawer.Close className={CANCEL_BUTTON_CLASS}>{children}</Drawer.Close>
                  )}
                />
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.VirtualKeyboardProvider>
    </Drawer.Root>
  )
}
