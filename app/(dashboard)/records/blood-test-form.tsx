'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { Info, Plus, Save } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from 'react'
import { useForm, useWatch, type DefaultValues } from 'react-hook-form'
import { z } from 'zod'

import { NumberField } from '@/components/number-field'
import { OfflineNotice } from '@/components/offline-notice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { BloodTestPrefill } from '@/lib/ai/blood-test-extraction'
import { withNetworkErrorFallback } from '@/lib/network-error'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  BLOOD_TEST_ANALYTES,
  StoredBloodTestSchema,
  type BloodTest,
  type BloodTestAnalyte
} from '@/lib/schemas'
import { toLocalDateString } from '@/lib/utils'

import { BloodTestAiPanel } from './blood-test-ai-panel'
import {
  BAD_NUMBER_INPUT_MESSAGE,
  BLOOD_TEST_FORM_GROUPS,
  findBadInputAnalytes,
  findIncompleteAnalytes,
  findSaveBlockers,
  detailTextSchema,
  INCOMPLETE_RESULT_MESSAGE,
  localDateTimeSchema,
  RESULT_DETAIL_FIELDS,
  ResultDetailsSchema,
  resultValueFieldName,
  summarizeResultDetails,
  type ResultDetails,
  toBloodTestResults,
  toResultsFormValues
} from './blood-test-form-results'
import { countPrefilledFields, planPrefill, type PrefillField } from './blood-test-prefill-plan'
import { ResultDetailsSheet } from './result-details-sheet'
import { createBloodTestAction, type CreateBloodTestState } from './new/actions'
import { updateBloodTestAction, type UpdateBloodTestState } from './actions'

// 每個項目都可以不填（只複查部分項目時其他留白，畫面上顯示「未測」），但至少要填一項（ADR-011）。
// 原始資料欄位的規則與面板共用（ResultDetailsSchema）
function resultFieldsSchema(analyte: BloodTestAnalyte) {
  const { max } = BLOOD_TEST_ANALYTE_SPECS[analyte]
  return z.object({
    value: z.number().positive('數值必須大於 0').max(max, '數值超出檢驗合理範圍').optional(),
    ...ResultDetailsSchema.shape
  })
}

// 「至少一個項目」不寫成 schema 的 refine：錯誤只能放在 errors.root，
// 而 react-hook-form 送出前會清掉 root 的錯誤（保留給伺服器錯誤），驗證會失效。
// 改在 onSubmit 用 findSaveBlockers 檢查
const bloodTestFormSchema = z.object({
  testDate: StoredBloodTestSchema.shape.testDate,
  hospitalName: StoredBloodTestSchema.shape.hospitalName,
  notes: StoredBloodTestSchema.shape.notes,
  instrument: detailTextSchema(40),
  measuredAt: localDateTimeSchema,
  results: z.object({
    BUN: resultFieldsSchema('BUN'),
    CREA: resultFieldsSchema('CREA'),
    SDMA: resultFieldsSchema('SDMA'),
    PHOS: resultFieldsSchema('PHOS'),
    HCT: resultFieldsSchema('HCT'),
    K: resultFieldsSchema('K'),
    TCA: resultFieldsSchema('TCA'),
    ICA: resultFieldsSchema('ICA'),
    ALB: resultFieldsSchema('ALB'),
    NA: resultFieldsSchema('NA'),
    CL: resultFieldsSchema('CL'),
    TCO2: resultFieldsSchema('TCO2'),
    HCO3: resultFieldsSchema('HCO3')
  }),
  hasConfirmedReport: z.boolean()
})

type BloodTestFormInput = z.input<typeof bloodTestFormSchema>
type BloodTestFormOutput = z.output<typeof bloodTestFormSchema>

// placeholder 只示範輸入格式，不放參考範圍：各醫院的參考範圍不同，
// 放了容易被當成「正常值」判讀，數值請以醫院報告為準
const FIELD_HINTS: Record<BloodTestAnalyte, { placeholder: string; step: string }> = {
  BUN: { placeholder: '例：32.5', step: '0.1' },
  CREA: { placeholder: '例：2.1', step: '0.1' },
  SDMA: { placeholder: '例：18', step: '1' },
  PHOS: { placeholder: '例：4.6', step: '0.1' },
  HCT: { placeholder: '例：35', step: '0.1' },
  K: { placeholder: '例：4.2', step: '0.1' },
  TCA: { placeholder: '例：9.8', step: '0.1' },
  ICA: { placeholder: '例：1.25', step: '0.01' },
  ALB: { placeholder: '例：3.2', step: '0.1' },
  NA: { placeholder: '例：152', step: '1' },
  CL: { placeholder: '例：118', step: '1' },
  TCO2: { placeholder: '例：20', step: '1' },
  HCO3: { placeholder: '例：20', step: '0.1' }
}

// 數值預設為空白而不是 0：0 會被當成「有驗」，而且會被判讀成偏低
function toDefaultValues(bloodTest: BloodTest | undefined): DefaultValues<BloodTestFormInput> {
  const { instrument, measuredAt, results } = toResultsFormValues(bloodTest?.results ?? [])
  return {
    testDate: bloodTest?.testDate ?? toLocalDateString(new Date()),
    hospitalName: bloodTest?.hospitalName ?? '',
    notes: bloodTest?.notes ?? '',
    instrument,
    measuredAt,
    results,
    hasConfirmedReport: false
  }
}

// 空白欄位存成 undefined（未測），不用 valueAsNumber：它會把空白變成 NaN
function toOptionalNumber(value: unknown): number | undefined {
  return value === '' || value === undefined || value === null ? undefined : Number(value)
}

function toResultDetails(fields: Partial<ResultDetails> | undefined): ResultDetails {
  return {
    rawValueText: fields?.rawValueText ?? '',
    rawUnit: fields?.rawUnit ?? '',
    referenceRangeText: fields?.referenceRangeText ?? '',
    instrument: fields?.instrument ?? '',
    measuredAt: fields?.measuredAt ?? ''
  }
}

// 包在模組層級，避免每次 render 都產生新的 action 函式
const createWithFallback = withNetworkErrorFallback(createBloodTestAction)
const updateWithFallback = withNetworkErrorFallback(updateBloodTestAction)

const INITIAL_CREATE_STATE: CreateBloodTestState = { status: 'idle' }
const INITIAL_UPDATE_STATE: UpdateBloodTestState = { status: 'idle' }

// 新增與編輯共用同一份表單：傳入 bloodTest 就是編輯該筆紀錄。
// returnHref 是儲存成功後回到的紀錄頁網址（編輯時帶著原本的時間篩選）。
// aiExtraction 有傳入時顯示「拍照辨識報告」，只在新增時提供（ADR-010）
export function BloodTestForm({
  bloodTest,
  returnHref = '/records',
  aiExtraction
}: {
  bloodTest?: BloodTest
  returnHref?: string
  aiExtraction?: { initialRemaining: number | undefined }
}) {
  const router = useRouter()
  const [createState, createAction, isCreating] = useActionState(
    createWithFallback,
    INITIAL_CREATE_STATE
  )
  const [updateState, updateAction, isUpdating] = useActionState(
    updateWithFallback,
    INITIAL_UPDATE_STATE
  )
  const bloodTestId = bloodTest?.id
  const isEditing = bloodTestId !== undefined
  const state = isEditing ? updateState : createState
  const isPending = isEditing ? isUpdating : isCreating

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    setError,
    clearErrors,
    control,
    formState: { errors, isSubmitting }
  } = useForm<BloodTestFormInput, unknown, BloodTestFormOutput>({
    resolver: zodResolver(bloodTestFormSchema),
    defaultValues: toDefaultValues(bloodTest)
  })
  const watchedResults = useWatch({ control, name: 'results' })
  const watchedInstrument = useWatch({ control, name: 'instrument' })

  // 每個欄位下方的 AI 辨識說明。使用者手動修改該欄後就移除，避免把人工輸入誤標成 AI 辨識
  const [aiNotes, setAiNotes] = useState<Partial<Record<PrefillField, string>>>({})
  // 由 AI 填入（數值或只有原始寫法）、使用者還沒改過的項目。儲存時標記為 AI_EXTRACTED，並要求先勾選「已核對」
  const [aiFilled, setAiFilled] = useState<Partial<Record<BloodTestAnalyte, true>>>({})
  const hasAiFilledValues = Object.keys(aiFilled).length > 0
  // AI 填入的數值。AI 同時帶入它讀到的原始寫法；使用者改成不同的數值，代表 AI 讀錯了，
  // 那份原始寫法也是錯的，要一併清掉，否則存檔後數值和原始寫法互相矛盾
  const aiValuesRef = useRef<Partial<Record<BloodTestAnalyte, number>>>({})
  // 檢驗日期預設是今天、不是空白，所以另外記錄「使用者或前一頁辨識是否已經設定過」
  const [isTestDateSet, setIsTestDateSet] = useState(false)
  // 表單一開始的檢驗日期。AI 辨識要等幾秒，結果回來時呼叫的 applyPrefill 可能來自較早的 render，
  // isTestDateSet 會是舊值；所以同時比對表單的即時值，只要日期已經不是預設值，就視為使用者改過
  const [initialTestDate] = useState(() => getValues('testDate'))
  // 正在編輯哪個項目的「報告原始資料」。面板關閉時保留最後一個項目，關閉動畫期間標題才不會消失
  const [detailsAnalyte, setDetailsAnalyte] = useState<BloodTestAnalyte>('BUN')
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)

  function openDetails(analyte: BloodTestAnalyte) {
    setDetailsAnalyte(analyte)
    setIsDetailsOpen(true)
  }

  // 面板按「完成」才寫回表單（使用者決定，2026-12-01）
  function applyDetails(analyte: BloodTestAnalyte, details: ResultDetails) {
    const current = getValues(`results.${analyte}`)
    // 只有原始寫法、沒有數值的項目，原始寫法就是它的「結果」：使用者改了它，就不再是 AI 辨識的內容
    if (
      current.value === undefined &&
      current.rawValueText.trim() !== details.rawValueText.trim()
    ) {
      clearAiFilled(analyte)
      clearAiNote(analyte)
    }
    for (const field of RESULT_DETAIL_FIELDS) {
      setValue(`results.${analyte}.${field}`, details[field], { shouldDirty: true })
    }
    clearErrors(RESULT_DETAIL_FIELDS.map((field) => `results.${analyte}.${field}` as const))
    setIsDetailsOpen(false)
  }

  function clearAiFilled(analyte: BloodTestAnalyte) {
    setAiFilled((filled) => {
      if (!(analyte in filled)) return filled
      const next = { ...filled }
      delete next[analyte]
      return next
    })
  }

  function clearAiNote(field: PrefillField) {
    setAiNotes((notes) => {
      if (!(field in notes)) return notes
      const next = { ...notes }
      delete next[field]
      return next
    })
  }

  // 數值改得和 AI 讀到的不同時，清掉 AI 帶入的原始寫法。在離開欄位與送出時檢查，
  // 不在輸入時檢查：打字途中的數值（例如「4.」）一定和 AI 的不同，會誤清掉
  function dropStaleAiRawText(analyte: BloodTestAnalyte) {
    const aiValue = aiValuesRef.current[analyte]
    if (aiValue === undefined || getValues(resultValueFieldName(analyte)) === aiValue) return
    delete aiValuesRef.current[analyte]
    setValue(`results.${analyte}.rawValueText`, '', { shouldDirty: true })
  }

  // 只有使用者輸入會觸發 register 的 onChange，setValue（AI 預填）不會，所以可以用來區分兩者
  function handleUserEdit(field: PrefillField) {
    if (field === 'testDate') setIsTestDateSet(true)
    if (field !== 'testDate' && field !== 'hospitalName') {
      // 「請輸入有效的數字」是送出前另外檢查的，不會隨著重新輸入自動消失，改過就先清掉
      if (errors.results?.[field]?.value?.type === 'badInput') {
        clearErrors(resultValueFieldName(field))
      }
      // 「填了原始資料，請一併輸入數值…」也是送出時另外設的；補上數值就已經改正，不要讓訊息留著
      if (errors.results?.[field]?.rawValueText?.message === INCOMPLETE_RESULT_MESSAGE) {
        clearErrors(`results.${field}.rawValueText`)
      }
      clearAiFilled(field)
    }
    clearAiNote(field)
  }

  function applyPrefill(prefill: BloodTestPrefill): number {
    const current = getValues()
    const plan = planPrefill(prefill, {
      ...current,
      isTestDateDirty: isTestDateSet || current.testDate !== initialTestDate
    })
    const options = { shouldDirty: true, shouldValidate: true }
    if (plan.testDate !== undefined) {
      setValue('testDate', plan.testDate, options)
      setIsTestDateSet(true)
    }
    if (plan.hospitalName !== undefined) setValue('hospitalName', plan.hospitalName, options)
    if (plan.instrument !== undefined) setValue('instrument', plan.instrument, options)
    if (plan.measuredAt !== undefined) setValue('measuredAt', plan.measuredAt, options)

    const filledAnalytes = BLOOD_TEST_ANALYTES.filter((analyte) => plan.results[analyte])
    for (const analyte of filledAnalytes) {
      const result = plan.results[analyte]
      if (!result) continue
      if (result.value !== undefined) {
        setValue(resultValueFieldName(analyte), result.value, options)
        aiValuesRef.current[analyte] = result.value
      }
      for (const field of RESULT_DETAIL_FIELDS) {
        setValue(`results.${analyte}.${field}`, result.details[field], { shouldDirty: true })
      }
    }
    for (const analyte of BLOOD_TEST_ANALYTES) {
      const carried = plan.carriedDown[analyte]
      if (carried?.instrument !== undefined) {
        setValue(`results.${analyte}.instrument`, carried.instrument, { shouldDirty: true })
      }
      if (carried?.measuredAt !== undefined) {
        setValue(`results.${analyte}.measuredAt`, carried.measuredAt, { shouldDirty: true })
      }
    }
    if (filledAnalytes.length > 0) {
      setAiFilled((filled) => ({
        ...filled,
        ...Object.fromEntries(filledAnalytes.map((analyte) => [analyte, true]))
      }))
      // 新填入的數值還沒核對過，之前的勾選不算數
      setValue('hasConfirmedReport', false)
    }
    setAiNotes((notes) => ({ ...notes, ...plan.notes }))
    return countPrefilledFields(plan)
  }

  useEffect(() => {
    if (state.status === 'success') router.push(returnHref)
  }, [state.status, router, returnHref])

  function onSubmit(values: BloodTestFormOutput) {
    const incomplete = findIncompleteAnalytes(values)
    if (incomplete.length > 0) {
      for (const analyte of incomplete) {
        setError(`results.${analyte}.rawValueText`, { message: INCOMPLETE_RESULT_MESSAGE })
      }
      return
    }
    const results = toBloodTestResults(values, aiFilled, bloodTest?.results ?? [])
    const blockers = findSaveBlockers({
      resultCount: results.length,
      hasAiFilledValues,
      hasConfirmedReport: values.hasConfirmedReport
    })
    if (blockers.length > 0) {
      for (const blocker of blockers) setError(blocker.field, { message: blocker.message })
      return
    }
    const payload = {
      test: {
        testDate: values.testDate,
        hospitalName: values.hospitalName,
        notes: values.notes,
        results
      },
      hasConfirmedReport: values.hasConfirmedReport
    }
    startTransition(() => {
      if (bloodTestId) updateAction({ id: bloodTestId, payload })
      else createAction(payload)
    })
  }

  // 數字欄位填了不是數字的內容時，表單拿到的是空字串，會被當成「未測」存檔，
  // 所以先檢查瀏覽器的 badInput，有問題就停在這裡，不交給 handleSubmit
  function submitForm(event: FormEvent<HTMLFormElement>) {
    const badAnalytes = findBadInputAnalytes(event.currentTarget)
    if (badAnalytes.length > 0) {
      event.preventDefault()
      for (const analyte of badAnalytes) {
        setError(resultValueFieldName(analyte), {
          type: 'badInput',
          message: BAD_NUMBER_INPUT_MESSAGE
        })
      }
      return
    }
    // 用 Enter 送出時數值欄位不會先失去焦點，這裡再檢查一次
    for (const analyte of BLOOD_TEST_ANALYTES) dropStaleAiRawText(analyte)
    return handleSubmit(onSubmit)(event)
  }

  function renderResultField(analyte: BloodTestAnalyte) {
    const spec = BLOOD_TEST_ANALYTE_SPECS[analyte]
    const summary = summarizeResultDetails(watchedResults?.[analyte] ?? {})
    const fieldErrors = errors.results?.[analyte]
    const detailsError = RESULT_DETAIL_FIELDS.map((field) => fieldErrors?.[field]?.message).find(
      Boolean
    )
    const detailsErrorId = `results-${analyte}-details-error`
    return (
      // 每個項目一張有外框的卡片：數值、單位、原始資料入口都在框內，項目之間的邊界清楚
      <div key={analyte} className="space-y-2 rounded-xl border bg-card p-3">
        <NumberField
          id={resultValueFieldName(analyte)}
          label={spec.label}
          step={FIELD_HINTS[analyte].step}
          unit={spec.unit}
          placeholder={FIELD_HINTS[analyte].placeholder}
          register={register}
          registerOptions={{
            setValueAs: toOptionalNumber,
            onChange: () => handleUserEdit(analyte),
            onBlur: () => dropStaleAiRawText(analyte)
          }}
          error={fieldErrors?.value}
          hint={aiNotes[analyte]}
        />
        <button
          type="button"
          className="flex w-full items-start gap-1 text-left text-xs"
          aria-haspopup="dialog"
          aria-describedby={detailsError ? detailsErrorId : undefined}
          onClick={() => openDetails(analyte)}
        >
          {summary ? (
            <>
              <span className="min-w-0 flex-1 break-words text-muted-foreground">
                <span className="sr-only">{`${spec.label} 報告原始資料：`}</span>
                {summary}
              </span>
              <span className="shrink-0 text-primary">編輯</span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1 text-primary">
              <Plus className="size-3.5" aria-hidden="true" />
              {/* 13 個按鈕的可見文字相同，螢幕閱讀器要另外念出是哪個項目 */}
              <span className="sr-only">{spec.label} </span>
              報告原始資料
            </span>
          )}
        </button>
        {detailsError && (
          <p id={detailsErrorId} className="text-xs text-destructive">
            {detailsError}
          </p>
        )}
      </div>
    )
  }

  return (
    <div>
      <div className="mb-5 rounded-2xl bg-secondary/80 p-4 text-xs leading-relaxed text-secondary-foreground">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-1">
            <p>
              數值請以欄位標示的單位輸入。報告單位不同時請自行換算；報告上的原始寫法與單位可以記在各項目的「報告原始資料」。
            </p>
            <p>這次沒有驗的項目留白即可，會顯示為「未測」；至少要輸入一個項目。</p>
          </div>
        </div>
      </div>
      {aiExtraction && !isEditing && (
        <BloodTestAiPanel
          initialRemaining={aiExtraction.initialRemaining}
          onPrefill={applyPrefill}
        />
      )}
      <form onSubmit={submitForm} className="space-y-4" noValidate>
        <OfflineNotice />
        <div className="space-y-1.5">
          <Label htmlFor="testDate">檢驗日期</Label>
          <Input
            id="testDate"
            type="date"
            aria-invalid={!!errors.testDate}
            aria-describedby={
              [aiNotes.testDate ? 'testDate-hint' : null, errors.testDate ? 'testDate-error' : null]
                .filter(Boolean)
                .join(' ') || undefined
            }
            {...register('testDate', { onChange: () => handleUserEdit('testDate') })}
          />
          {aiNotes.testDate && (
            <p id="testDate-hint" className="text-xs text-muted-foreground">
              {aiNotes.testDate}
            </p>
          )}
          {errors.testDate && (
            <p id="testDate-error" className="text-xs text-destructive">
              {errors.testDate.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="hospitalName">醫院名稱（選填）</Label>
          <Input
            id="hospitalName"
            placeholder="例如：安家貓專科動物醫院"
            aria-describedby={aiNotes.hospitalName ? 'hospitalName-hint' : undefined}
            {...register('hospitalName', { onChange: () => handleUserEdit('hospitalName') })}
          />
          {aiNotes.hospitalName && (
            <p id="hospitalName-hint" className="text-xs text-muted-foreground">
              {aiNotes.hospitalName}
            </p>
          )}
        </div>

        {/* 儀器與檢驗時間整次填一次，套用到所有項目（使用者決定，2026-11-30）*/}
        <fieldset className="space-y-3 rounded-2xl border p-3">
          <legend className="px-1 text-sm font-medium">儀器與檢驗時間（選填）</legend>
          <p className="text-xs text-muted-foreground">
            套用到所有項目。同一份報告用到兩台儀器時，可以在個別項目的「報告原始資料」裡另外填。
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="instrument">儀器</Label>
              <Input
                id="instrument"
                placeholder="例如：IDEXX Catalyst One"
                aria-invalid={!!errors.instrument}
                aria-describedby={errors.instrument ? 'instrument-error' : undefined}
                {...register('instrument')}
              />
              {errors.instrument && (
                <p id="instrument-error" className="text-xs text-destructive">
                  {errors.instrument.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="measuredAt">檢驗時間</Label>
              <Input
                id="measuredAt"
                type="datetime-local"
                aria-invalid={!!errors.measuredAt}
                aria-describedby={errors.measuredAt ? 'measuredAt-error' : undefined}
                {...register('measuredAt')}
              />
              {errors.measuredAt && (
                <p id="measuredAt-error" className="text-xs text-destructive">
                  {errors.measuredAt.message}
                </p>
              )}
            </div>
          </div>
        </fieldset>

        {BLOOD_TEST_FORM_GROUPS.map((group) => (
          <fieldset key={group.title} className="space-y-3">
            <legend className="text-sm font-semibold">{group.title}</legend>
            <div className="grid grid-cols-2 items-start gap-2.5">
              {group.analytes.map(renderResultField)}
            </div>
          </fieldset>
        ))}

        <div className="space-y-1.5">
          <Label htmlFor="notes">備註（選填）</Label>
          <Textarea id="notes" rows={2} maxLength={100} {...register('notes')} />
          {errors.notes && <p className="text-xs text-destructive">{errors.notes.message}</p>}
        </div>

        {errors.root && (
          <p role="alert" className="text-sm text-destructive">
            {errors.root.message}
          </p>
        )}

        {hasAiFilledValues && (
          <div className="space-y-1.5 rounded-xl border border-primary/40 bg-secondary/60 p-3">
            <div className="flex items-start gap-2">
              <input
                id="hasConfirmedReport"
                type="checkbox"
                className="mt-0.5 size-4 shrink-0"
                aria-invalid={!!errors.hasConfirmedReport}
                aria-describedby={
                  errors.hasConfirmedReport ? 'hasConfirmedReport-error' : undefined
                }
                {...register('hasConfirmedReport')}
              />
              <label htmlFor="hasConfirmedReport" className="text-sm leading-relaxed">
                我已對照報告核對所有數值（含 AI 填入的項目）
              </label>
            </div>
            {errors.hasConfirmedReport && (
              <p id="hasConfirmedReport-error" className="text-xs text-destructive">
                {errors.hasConfirmedReport.message}
              </p>
            )}
          </div>
        )}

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
              {isEditing ? '儲存變更' : '儲存血檢紀錄'}
            </>
          )}
        </Button>
      </form>
      <ResultDetailsSheet
        open={isDetailsOpen}
        onOpenChange={setIsDetailsOpen}
        title={`${BLOOD_TEST_ANALYTE_SPECS[detailsAnalyte].label} 報告原始資料`}
        unit={BLOOD_TEST_ANALYTE_SPECS[detailsAnalyte].unit}
        sharedInstrument={watchedInstrument ?? ''}
        initial={toResultDetails(getValues(`results.${detailsAnalyte}`))}
        onDone={(details) => applyDetails(detailsAnalyte, details)}
      />
    </div>
  )
}
