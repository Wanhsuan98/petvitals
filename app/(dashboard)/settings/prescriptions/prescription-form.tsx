'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { Save } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import type { z } from 'zod'

import { ConfirmDeleteButton } from '@/components/confirm-delete-button'
import { OfflineNotice } from '@/components/offline-notice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { withNetworkErrorFallback } from '@/lib/network-error'
import { getPrescriptionStatus, PRESCRIPTION_KIND_LABELS } from '@/lib/prescriptions'
import { PRESCRIPTION_KINDS, PrescriptionWriteSchema, type Prescription } from '@/lib/schemas'
import { useLocalTime } from '@/lib/use-local-time'
import { toLocalDateString } from '@/lib/utils'

import {
  createPrescriptionAction,
  deletePrescriptionAction,
  updatePrescriptionAction,
  type PrescriptionActionState
} from './actions'

type PrescriptionFormInput = z.input<typeof PrescriptionWriteSchema>
type PrescriptionFormOutput = z.output<typeof PrescriptionWriteSchema>

// 包在模組層級，避免每次 render 都產生新的 action 函式
const createWithFallback = withNetworkErrorFallback(createPrescriptionAction)
const updateWithFallback = withNetworkErrorFallback(updatePrescriptionAction)

const INITIAL_STATE: PrescriptionActionState = { status: 'idle' }

// 選單收合時顯示的文字：沒有傳入時 Select 會直接顯示代碼（例如「MEDICATION」）
function getKindLabel(value: unknown): string {
  const kind = PRESCRIPTION_KINDS.find((option) => option === value)
  return kind ? PRESCRIPTION_KIND_LABELS[kind] : ''
}

// 日期欄位清空時是空字串，存成 undefined（沒填），不讓格式檢查擋下
function toOptionalDate(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function toDefaultValues(item: Prescription | undefined): PrescriptionFormInput {
  return {
    name: item?.name ?? '',
    kind: item?.kind ?? 'MEDICATION',
    dosage: item?.dosage ?? '',
    startDate: item?.startDate,
    endDate: item?.endDate,
    notes: item?.notes ?? ''
  }
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null
  return (
    <p id={id} className="text-xs text-destructive">
      {message}
    </p>
  )
}

// 新增與編輯共用同一份表單：傳入 prescription 就是編輯該項目。
// listHref 是儲存、刪除後回到的清單網址（含來源，ADR-016）
export function PrescriptionForm({
  prescription,
  listHref
}: {
  prescription?: Prescription
  listHref: string
}) {
  const router = useRouter()
  const [createState, createAction, isCreating] = useActionState(createWithFallback, INITIAL_STATE)
  const [updateState, updateAction, isUpdating] = useActionState(updateWithFallback, INITIAL_STATE)
  const prescriptionId = prescription?.id
  const isEditing = prescriptionId !== undefined
  const state = isEditing ? updateState : createState
  const isPending = isEditing ? isUpdating : isCreating

  // 「今天停用」用裝置本地日期；伺服器渲染時還不知道，按鈕先停用
  const localTime = useLocalTime()
  const todayDate = localTime === null ? null : toLocalDateString(new Date(localTime))

  const {
    control,
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting }
  } = useForm<PrescriptionFormInput, unknown, PrescriptionFormOutput>({
    resolver: zodResolver(PrescriptionWriteSchema),
    defaultValues: toDefaultValues(prescription)
  })
  const endDate = useWatch({ control, name: 'endDate' })
  const startDate = useWatch({ control, name: 'startDate' })
  // 「今天停用」只給使用中、還沒填停用日期的項目：尚未開始的項目填今天會早於開始日期，
  // 被表單擋下又看不懂原因；取消預定的用藥請直接刪除
  const canStopToday =
    isEditing &&
    todayDate !== null &&
    !endDate &&
    getPrescriptionStatus({ startDate }, todayDate) === 'ACTIVE'

  useEffect(() => {
    if (state.status === 'success') router.push(listHref)
  }, [state.status, router, listHref])

  function onSubmit(values: PrescriptionFormOutput) {
    startTransition(() => {
      if (prescriptionId) updateAction({ id: prescriptionId, values })
      else createAction(values)
    })
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <OfflineNotice />

      <div className="space-y-1.5">
        <Label htmlFor="name">名稱</Label>
        <Input
          id="name"
          maxLength={40}
          placeholder="例如：降磷劑、腎臟處方飼料"
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? 'name-error' : undefined}
          {...register('name')}
        />
        <FieldError id="name-error" message={errors.name?.message} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="kind">類型</Label>
        <Controller
          control={control}
          name="kind"
          render={({ field }) => (
            <Select name={field.name} value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="kind" className="w-full">
                <SelectValue>{getKindLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PRESCRIPTION_KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {PRESCRIPTION_KIND_LABELS[kind]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="dosage">劑量與頻率（選填）</Label>
        <Input
          id="dosage"
          maxLength={60}
          placeholder="例如：1/4 顆，每天 2 次，混在罐頭裡"
          aria-invalid={!!errors.dosage}
          aria-describedby={errors.dosage ? 'dosage-error' : 'dosage-hint'}
          {...register('dosage')}
        />
        <p id="dosage-hint" className="text-xs text-muted-foreground">
          照獸醫師的指示原文記錄即可，App 不會檢查劑量。
        </p>
        <FieldError id="dosage-error" message={errors.dosage?.message} />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor="startDate">開始日期（選填）</Label>
          <Input
            id="startDate"
            type="date"
            aria-invalid={!!errors.startDate}
            aria-describedby={errors.startDate ? 'startDate-error' : undefined}
            {...register('startDate', { setValueAs: toOptionalDate })}
          />
          <FieldError id="startDate-error" message={errors.startDate?.message} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="endDate">停用日期（選填）</Label>
          <Input
            id="endDate"
            type="date"
            aria-invalid={!!errors.endDate}
            aria-describedby={errors.endDate ? 'endDate-error' : 'endDate-hint'}
            {...register('endDate', { setValueAs: toOptionalDate })}
          />
          <FieldError id="endDate-error" message={errors.endDate?.message} />
        </div>
      </div>
      <div id="endDate-hint" className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted-foreground">
          停用後填上停用日期即可，項目會保留在「已停用」裡。
        </p>
        {canStopToday && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              if (todayDate) setValue('endDate', todayDate, { shouldDirty: true })
            }}
          >
            今天停用
          </Button>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="notes">備註（選填）</Label>
        <Textarea
          id="notes"
          rows={2}
          maxLength={200}
          placeholder="例如：飯後給藥、換藥原因"
          {...register('notes')}
        />
        <FieldError id="notes-error" message={errors.notes?.message} />
      </div>

      {state.status === 'error' && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}

      <Button type="submit" size="lg" disabled={isSubmitting || isPending} className="w-full">
        {isSubmitting || isPending ? (
          '儲存中…'
        ) : (
          <>
            <Save className="size-5" aria-hidden="true" />
            {isEditing ? '儲存變更' : '新增項目'}
          </>
        )}
      </Button>

      {/* 刪除是給記錯的項目用；停藥請填停用日期，保留歷史 */}
      {prescriptionId && (
        <div className="flex flex-col items-center gap-1 border-t pt-4">
          <ConfirmDeleteButton
            itemLabel="這個項目"
            onDelete={() => deletePrescriptionAction({ status: 'idle' }, prescriptionId)}
            onDeleted={() => router.push(listHref)}
          />
          <p className="text-xs text-muted-foreground">
            只有記錯時才刪除；停藥請填停用日期，回診時才看得到用藥歷史。
          </p>
        </div>
      )}
    </form>
  )
}
