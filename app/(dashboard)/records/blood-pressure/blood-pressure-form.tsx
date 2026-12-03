'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { Save } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'

import { ConfirmDeleteButton } from '@/components/confirm-delete-button'
import { NumberField } from '@/components/number-field'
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
import { BLOOD_PRESSURE_METHOD_LABELS, BLOOD_PRESSURE_SETTING_LABELS } from '@/lib/blood-pressure'
import { withNetworkErrorFallback } from '@/lib/network-error'
import {
  BLOOD_PRESSURE_METHODS,
  BLOOD_PRESSURE_SETTINGS,
  BloodPressureWriteSchema,
  MEASURED_AT_IN_FUTURE_MESSAGE,
  type BloodPressureReading
} from '@/lib/schemas'

import { isLocalDateTimeInput, toLocalDateTimeInput } from '../blood-test-form-results'
import {
  createBloodPressureAction,
  deleteBloodPressureAction,
  updateBloodPressureAction,
  type BloodPressureActionState
} from './actions'

// 表單上的測量時間是 datetime-local 的值（裝置本地時間），送出時才轉成 ISO
const bloodPressureFormSchema = BloodPressureWriteSchema.omit({ measuredAt: true }).extend({
  measuredAtLocal: z
    .string()
    .refine(isLocalDateTimeInput, '請輸入正確的日期與時間')
    .refine((text) => new Date(text).getTime() <= Date.now(), MEASURED_AT_IN_FUTURE_MESSAGE),
  // 收縮壓是必填，但新增時欄位一開始是空白（undefined）：輸入型別允許空白，驗證時擋下
  systolicMmHg: BloodPressureWriteSchema.shape.systolicMmHg.optional().transform((value, ctx) => {
    if (value !== undefined) return value
    ctx.addIssue({ code: 'custom', message: '請輸入收縮壓' })
    return z.NEVER
  })
})

type BloodPressureFormInput = z.input<typeof bloodPressureFormSchema>
type BloodPressureFormOutput = z.output<typeof bloodPressureFormSchema>

// 包在模組層級，避免每次 render 都產生新的 action 函式
const createWithFallback = withNetworkErrorFallback(createBloodPressureAction)
const updateWithFallback = withNetworkErrorFallback(updateBloodPressureAction)

const INITIAL_STATE: BloodPressureActionState = { status: 'idle' }

// 選單收合時顯示的文字：沒有傳入時 Select 會直接顯示代碼（例如「UNKNOWN」）
function getMethodLabel(value: unknown): string {
  const method = BLOOD_PRESSURE_METHODS.find((option) => option === value)
  return method ? BLOOD_PRESSURE_METHOD_LABELS[method] : ''
}

function getSettingLabel(value: unknown): string {
  const setting = BLOOD_PRESSURE_SETTINGS.find((option) => option === value)
  return setting ? BLOOD_PRESSURE_SETTING_LABELS[setting] : ''
}

// 空白欄位存成 undefined，不用 valueAsNumber：它會把空白變成 NaN
function toOptionalNumber(value: unknown): number | undefined {
  return value === '' || value === undefined || value === null ? undefined : Number(value)
}

function toDefaultValues(reading: BloodPressureReading | undefined): BloodPressureFormInput {
  return {
    // 測量時間依裝置時區顯示，伺服器渲染時不知道使用者的時區，所以掛載後才填入（見下方 useEffect）
    measuredAtLocal: '',
    systolicMmHg: reading?.systolicMmHg,
    readingCount: reading?.readingCount,
    method: reading?.method ?? 'UNKNOWN',
    setting: reading?.setting ?? 'CLINIC',
    isTreating: reading?.isTreating ?? false,
    notes: reading?.notes ?? ''
  }
}

// 新增與編輯共用同一份表單：傳入 reading 就是編輯該筆紀錄。returnHref 是儲存成功後回到的紀錄頁網址
export function BloodPressureForm({
  reading,
  returnHref
}: {
  reading?: BloodPressureReading
  returnHref: string
}) {
  const router = useRouter()
  const [createState, createAction, isCreating] = useActionState(createWithFallback, INITIAL_STATE)
  const [updateState, updateAction, isUpdating] = useActionState(updateWithFallback, INITIAL_STATE)
  const readingId = reading?.id
  const isEditing = readingId !== undefined
  const state = isEditing ? updateState : createState
  const isPending = isEditing ? isUpdating : isCreating

  const {
    control,
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting }
  } = useForm<BloodPressureFormInput, unknown, BloodPressureFormOutput>({
    resolver: zodResolver(bloodPressureFormSchema),
    defaultValues: toDefaultValues(reading)
  })

  // 新增時預設為現在，編輯時為原本的測量時間，都以裝置本地時間顯示。使用者已經動過就不覆蓋
  const originalMeasuredAt = reading?.measuredAt
  useEffect(() => {
    if (getValues('measuredAtLocal') !== '') return
    setValue(
      'measuredAtLocal',
      toLocalDateTimeInput(originalMeasuredAt ?? new Date().toISOString())
    )
  }, [originalMeasuredAt, getValues, setValue])

  useEffect(() => {
    if (state.status === 'success') router.push(returnHref)
  }, [state.status, router, returnHref])

  function onSubmit({ measuredAtLocal, ...values }: BloodPressureFormOutput) {
    const payload = { ...values, measuredAt: new Date(measuredAtLocal).toISOString() }
    startTransition(() => {
      if (readingId) updateAction({ id: readingId, values: payload })
      else createAction(payload)
    })
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <OfflineNotice />

      <div className="space-y-1.5">
        <Label htmlFor="measuredAtLocal">測量時間</Label>
        <Input
          id="measuredAtLocal"
          type="datetime-local"
          aria-invalid={!!errors.measuredAtLocal}
          aria-describedby={errors.measuredAtLocal ? 'measuredAtLocal-error' : undefined}
          {...register('measuredAtLocal')}
        />
        {errors.measuredAtLocal && (
          <p id="measuredAtLocal-error" className="text-xs text-destructive">
            {errors.measuredAtLocal.message}
          </p>
        )}
      </div>

      <NumberField
        id="systolicMmHg"
        label="收縮壓 (mmHg)"
        inputMode="numeric"
        unit="mmHg"
        placeholder="例如：152"
        register={register}
        registerOptions={{ setValueAs: toOptionalNumber }}
        error={errors.systolicMmHg}
        hint="量了好幾次時，填獸醫算好的平均值（四捨五入到整數）"
      />

      <NumberField
        id="readingCount"
        label="量了幾次（選填）"
        inputMode="numeric"
        unit="次"
        placeholder="例如：5"
        register={register}
        registerOptions={{ setValueAs: toOptionalNumber }}
        error={errors.readingCount}
      />

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor="method">測量方式</Label>
          <Controller
            control={control}
            name="method"
            render={({ field }) => (
              <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="method" className="w-full">
                  <SelectValue>{getMethodLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {BLOOD_PRESSURE_METHODS.map((method) => (
                    <SelectItem key={method} value={method}>
                      {BLOOD_PRESSURE_METHOD_LABELS[method]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting">在哪裡量</Label>
          <Controller
            control={control}
            name="setting"
            render={({ field }) => (
              <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="setting" className="w-full">
                  <SelectValue>{getSettingLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {BLOOD_PRESSURE_SETTINGS.map((setting) => (
                    <SelectItem key={setting} value={setting}>
                      {BLOOD_PRESSURE_SETTING_LABELS[setting]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>
      </div>

      <div className="flex items-start gap-2">
        <input
          id="isTreating"
          type="checkbox"
          className="mt-0.5 size-4 shrink-0"
          {...register('isTreating')}
        />
        <label htmlFor="isTreating" className="text-sm leading-relaxed">
          目前正在使用降血壓藥物
          <span className="block text-xs text-muted-foreground">
            依獸醫師告知勾選；清單上會加註「治療中」
          </span>
        </label>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="notes">備註（選填）</Label>
        <Textarea
          id="notes"
          rows={2}
          maxLength={200}
          placeholder="例如：量測時很緊張、先讓牠適應了 10 分鐘"
          {...register('notes')}
        />
        {errors.notes && <p className="text-xs text-destructive">{errors.notes.message}</p>}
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
            {isEditing ? '儲存變更' : '儲存血壓紀錄'}
          </>
        )}
      </Button>

      {/* 編輯時才有刪除；刪除後這筆紀錄已不存在，回到詳細頁（ADR-012） */}
      {readingId && (
        <div className="flex justify-center border-t pt-4">
          <ConfirmDeleteButton
            itemLabel="這筆血壓紀錄"
            onDelete={() => deleteBloodPressureAction({ status: 'idle' }, readingId)}
            onDeleted={() => router.push(returnHref)}
          />
        </div>
      )}
    </form>
  )
}
