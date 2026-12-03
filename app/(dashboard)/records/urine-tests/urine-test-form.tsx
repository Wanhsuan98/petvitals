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
import { withNetworkErrorFallback } from '@/lib/network-error'
import {
  refineHasUrineResult,
  TEST_DATE_IN_FUTURE_MESSAGE,
  URINE_INFLAMMATION_SIGNS,
  URINE_SAMPLE_METHODS,
  UrineTestFieldsSchema,
  type UrineTest
} from '@/lib/schemas'
import { URINE_INFLAMMATION_SIGNS_LABELS, URINE_SAMPLE_METHOD_LABELS } from '@/lib/urine-test'
import { toLocalDateString } from '@/lib/utils'

import {
  createUrineTestAction,
  deleteUrineTestAction,
  updateUrineTestAction,
  type UrineTestActionState
} from './actions'

// 空白欄位存成 undefined，不用 valueAsNumber：它會把空白變成 NaN
function toOptionalNumber(value: unknown): number | undefined {
  return value === '' || value === undefined || value === null ? undefined : Number(value)
}

// 表單用裝置的今天嚴格檢查檢驗日期；伺服器端因為時區不同，另外放寬一天（見 UrineTestWriteSchema）
const urineTestFormSchema = UrineTestFieldsSchema.omit({ id: true, petId: true, createdAt: true })
  .extend({
    testDate: UrineTestFieldsSchema.shape.testDate.refine(
      (date) => date <= toLocalDateString(new Date()),
      TEST_DATE_IN_FUTURE_MESSAGE
    ),
    // 編輯時 USG 以「1.020」這樣的文字帶入（數字欄位會把 1.020 顯示成 1.02，和報告寫法不同），
    // 沒改過就送出時，值仍是那段文字，所以先轉成數字再驗證
    usg: z
      .union([z.string(), z.number()])
      .optional()
      .transform(toOptionalNumber)
      .pipe(UrineTestFieldsSchema.shape.usg)
  })
  .superRefine(refineHasUrineResult)

type UrineTestFormInput = z.input<typeof urineTestFormSchema>
type UrineTestFormOutput = z.output<typeof urineTestFormSchema>

// 包在模組層級，避免每次 render 都產生新的 action 函式
const createWithFallback = withNetworkErrorFallback(createUrineTestAction)
const updateWithFallback = withNetworkErrorFallback(updateUrineTestAction)

const INITIAL_STATE: UrineTestActionState = { status: 'idle' }

// 選單收合時顯示的文字：沒有傳入時 Select 會直接顯示代碼（例如「UNKNOWN」）
function getSampleMethodLabel(value: unknown): string {
  const method = URINE_SAMPLE_METHODS.find((option) => option === value)
  return method ? URINE_SAMPLE_METHOD_LABELS[method] : ''
}

function getInflammationSignsLabel(value: unknown): string {
  const signs = URINE_INFLAMMATION_SIGNS.find((option) => option === value)
  return signs ? URINE_INFLAMMATION_SIGNS_LABELS[signs] : ''
}

function toDefaultValues(test: UrineTest | undefined): UrineTestFormInput {
  return {
    // 新增時的預設日期依裝置時區，伺服器渲染時不知道使用者的時區，所以掛載後才填入（見下方 useEffect）
    testDate: test?.testDate ?? '',
    hospitalName: test?.hospitalName ?? '',
    usg: test?.usg?.toFixed(3),
    upc: test?.upc,
    sampleMethod: test?.sampleMethod ?? 'UNKNOWN',
    inflammationSigns: test?.inflammationSigns ?? 'UNKNOWN',
    isTreating: test?.isTreating ?? false,
    notes: test?.notes ?? ''
  }
}

// 新增與編輯共用同一份表單：傳入 test 就是編輯該筆紀錄。returnHref 是儲存成功後回到的紀錄頁網址
export function UrineTestForm({ test, returnHref }: { test?: UrineTest; returnHref: string }) {
  const router = useRouter()
  const [createState, createAction, isCreating] = useActionState(createWithFallback, INITIAL_STATE)
  const [updateState, updateAction, isUpdating] = useActionState(updateWithFallback, INITIAL_STATE)
  const testId = test?.id
  const isEditing = testId !== undefined
  const state = isEditing ? updateState : createState
  const isPending = isEditing ? isUpdating : isCreating

  const {
    control,
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors, isSubmitting }
  } = useForm<UrineTestFormInput, unknown, UrineTestFormOutput>({
    resolver: zodResolver(urineTestFormSchema),
    defaultValues: toDefaultValues(test)
  })

  // 新增時預設為裝置的今天；編輯時已經有原本的日期，不覆蓋
  useEffect(() => {
    if (getValues('testDate') !== '') return
    setValue('testDate', toLocalDateString(new Date()))
  }, [getValues, setValue])

  useEffect(() => {
    if (state.status === 'success') router.push(returnHref)
  }, [state.status, router, returnHref])

  function onSubmit(values: UrineTestFormOutput) {
    startTransition(() => {
      if (testId) updateAction({ id: testId, values })
      else createAction(values)
    })
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <OfflineNotice />

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor="testDate">檢驗日期</Label>
          <Input
            id="testDate"
            type="date"
            aria-invalid={!!errors.testDate}
            aria-describedby={errors.testDate ? 'testDate-error' : undefined}
            {...register('testDate')}
          />
          {errors.testDate && (
            <p id="testDate-error" className="text-xs text-destructive">
              {errors.testDate.message}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hospitalName">醫院（選填）</Label>
          <Input
            id="hospitalName"
            maxLength={30}
            placeholder="例如：安家動物醫院"
            aria-invalid={!!errors.hospitalName}
            aria-describedby={errors.hospitalName ? 'hospitalName-error' : undefined}
            {...register('hospitalName')}
          />
          {errors.hospitalName && (
            <p id="hospitalName-error" className="text-xs text-destructive">
              {errors.hospitalName.message}
            </p>
          )}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">尿比重與 UPC 至少填一項，沒驗的留白。</p>

      <NumberField
        id="usg"
        label="尿比重 USG（選填）"
        step="0.001"
        placeholder="例如：1.020"
        register={register}
        registerOptions={{ setValueAs: toOptionalNumber }}
        error={errors.usg}
      />

      <NumberField
        id="upc"
        label="尿蛋白／肌酸酐比 UPC（選填）"
        step="0.01"
        placeholder="例如：0.15"
        register={register}
        // 「至少填一項」的錯誤掛在尿比重上：改 UPC 時一併重新檢查尿比重，補填後錯誤才會消失
        registerOptions={{ setValueAs: toOptionalNumber, deps: 'usg' }}
        error={errors.upc}
        hint="報告寫「<0.1」時填 0.1，並在備註註明"
      />

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor="sampleMethod">採樣方式</Label>
          <Controller
            control={control}
            name="sampleMethod"
            render={({ field }) => (
              <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="sampleMethod" className="w-full">
                  <SelectValue>{getSampleMethodLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {URINE_SAMPLE_METHODS.map((method) => (
                    <SelectItem key={method} value={method}>
                      {URINE_SAMPLE_METHOD_LABELS[method]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="inflammationSigns">發炎或出血</Label>
          <Controller
            control={control}
            name="inflammationSigns"
            render={({ field }) => (
              <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="inflammationSigns" className="w-full">
                  <SelectValue>{getInflammationSignsLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {URINE_INFLAMMATION_SIGNS.map((signs) => (
                    <SelectItem key={signs} value={signs}>
                      {URINE_INFLAMMATION_SIGNS_LABELS[signs]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        例如尿沉渣有紅血球、白血球或細菌。有發炎或出血時，UPC 可能偏高，判讀蛋白尿前需要先排除。
      </p>

      <div className="flex items-start gap-2">
        <input
          id="isTreating"
          type="checkbox"
          className="mt-0.5 size-4 shrink-0"
          {...register('isTreating')}
        />
        <label htmlFor="isTreating" className="text-sm leading-relaxed">
          目前正在使用降蛋白尿藥物
          <span className="block text-xs text-muted-foreground">
            例如 benazepril、telmisartan；依獸醫師告知勾選，清單上會加註「治療中」
          </span>
        </label>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="notes">備註（選填）</Label>
        <Textarea
          id="notes"
          rows={2}
          maxLength={200}
          placeholder="例如：UPC 報告寫 <0.1、尿沉渣有少量紅血球"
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
            {isEditing ? '儲存變更' : '儲存尿檢紀錄'}
          </>
        )}
      </Button>

      {/* 編輯時才有刪除；刪除後這筆紀錄已不存在，回到詳細頁（ADR-012） */}
      {testId && (
        <div className="flex justify-center border-t pt-4">
          <ConfirmDeleteButton
            itemLabel="這筆尿檢紀錄"
            onDelete={() => deleteUrineTestAction({ status: 'idle' }, testId)}
            onDeleted={() => router.push(returnHref)}
          />
        </div>
      )}
    </form>
  )
}
