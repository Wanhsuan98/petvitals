'use server'

import { revalidatePath } from 'next/cache'

import { createAnthropicClient, type AiCallOutcome } from '@/lib/ai/anthropic'
import { buildCareSummaryInput, hasEnoughDataForSummary } from '@/lib/ai/care-summary-input'
import {
  checkCareSummaryOutput,
  resolveMedicationCodes,
  type CareSummaryOutput
} from '@/lib/ai/care-summary-output'
import { generateCareSummary } from '@/lib/ai/generate-care-summary'
import {
  AiUsageForbiddenError,
  AiUsageLimitError,
  claimAiUsage,
  finishAiUsage,
  getRemainingAiUsage
} from '@/lib/data/ai-usage'
import { listBloodPressureReadings } from '@/lib/data/blood-pressure'
import { listBloodTests } from '@/lib/data/blood-tests'
import { getCatProfile } from '@/lib/data/cat-profile'
import { saveCareSummary, type SavedCareSummary } from '@/lib/data/care-summaries'
import { listDailyCareLogs } from '@/lib/data/daily-care-logs'
import { listPrescriptions } from '@/lib/data/prescriptions'
import { listUrineTests } from '@/lib/data/urine-tests'
import { createClient } from '@/lib/supabase/server'
import { toTaipeiDateString } from '@/lib/utils'

export type CareSummaryActionState = {
  status: 'idle' | 'error' | 'success'
  message?: string
  saved?: SavedCareSummary
  // 今天還剩幾次；查不到時為 undefined，畫面就不顯示次數
  remaining?: number
}

const INSUFFICIENT_DATA_MESSAGE = '資料不足，至少需要 7 天的照護紀錄或 1 筆血檢'
const LIMIT_REACHED_MESSAGE = '今天的整理次數已用完，明天再試'
const RETRY_MESSAGE = '目前無法產生摘要，請稍後再試'

function errorState(message: string, remaining?: number): CareSummaryActionState {
  return { status: 'error', message, remaining }
}

async function readRemaining(
  supabase: Awaited<ReturnType<typeof createClient>>,
  petId: string
): Promise<number | undefined> {
  try {
    return await getRemainingAiUsage(
      supabase,
      petId,
      'CARE_SUMMARY',
      toTaipeiDateString(new Date())
    )
  } catch (error) {
    console.error('[ai] 讀取剩餘次數失敗', error instanceof Error ? error.message : error)
    return undefined
  }
}

// 回診前照護摘要（ADR-010、ADR-018）：整理去識別化輸入 → AI → 內容檢查 → 用藥代號換回名稱 → 保存。
// 「今天」用台北日期：和使用次數的計算基準相同；伺服器不知道裝置時區
export async function generateCareSummaryAction(): Promise<CareSummaryActionState> {
  const supabase = await createClient()
  const {
    data: { user }
  } = await supabase.auth.getUser()
  if (!user) return errorState('登入狀態已過期，請重新登入')

  // petId 不讓 client 傳入，一律由登入者可以存取的貓查出
  const catProfile = await getCatProfile(supabase, user.id)
  if (!catProfile) return errorState('請先到設定頁建立貓咪資料')

  // 摘要的產生時間記為讀取資料的時間，見 saveCareSummary
  const dataReadAt = new Date().toISOString()
  const today = toTaipeiDateString(new Date())
  let built: ReturnType<typeof buildCareSummaryInput>
  try {
    const [dailyCareLogs, bloodTests, readings, urineTests, prescriptions] = await Promise.all([
      listDailyCareLogs(supabase, catProfile.id),
      listBloodTests(supabase, catProfile.id),
      listBloodPressureReadings(supabase, catProfile.id),
      listUrineTests(supabase, catProfile.id),
      listPrescriptions(supabase, catProfile.id)
    ])
    built = buildCareSummaryInput({
      catProfile,
      dailyCareLogs,
      bloodTests,
      bloodPressureReadings: readings.map((reading) => ({
        ...reading,
        date: toTaipeiDateString(new Date(reading.measuredAt))
      })),
      urineTests,
      prescriptions,
      today
    })
  } catch (error) {
    console.error('[ai] 整理摘要輸入失敗', error instanceof Error ? error.message : error)
    return errorState(RETRY_MESSAGE)
  }
  const { input, codeMap } = built

  // 資料不足時不呼叫 AI，也不計入次數
  if (!hasEnoughDataForSummary(input)) {
    return errorState(INSUFFICIENT_DATA_MESSAGE, await readRemaining(supabase, catProfile.id))
  }

  let usageId: string
  try {
    // 資料庫函式內會再確認權限，並以 advisory lock 擋住同時送出的請求
    usageId = await claimAiUsage(supabase, catProfile.id, 'CARE_SUMMARY')
  } catch (error) {
    if (error instanceof AiUsageLimitError) return errorState(LIMIT_REACHED_MESSAGE, 0)
    if (error instanceof AiUsageForbiddenError) return errorState('沒有這隻貓的使用權限')
    console.error('[ai] 占用摘要次數失敗', error instanceof Error ? error.message : error)
    return errorState(RETRY_MESSAGE)
  }

  let outcome: AiCallOutcome<CareSummaryOutput>
  try {
    outcome = await generateCareSummary(createAnthropicClient(), input)
  } catch (error) {
    // 只有設定錯誤（例如缺少金鑰）會走到這裡，API 錯誤已經在 generateCareSummary 轉成 FAILED
    console.error('[ai] 無法建立 AI client', error instanceof Error ? error.message : error)
    outcome = { status: 'FAILED', errorCode: 'CONFIG' }
  }

  // 格式通過後再檢查內容；不通過時整份不顯示，記為 INVALID（API 已處理並收費，計入次數）
  if (outcome.status === 'SUCCEEDED') {
    const check = checkCareSummaryOutput(outcome.data, input, codeMap)
    if (!check.ok) {
      outcome = {
        status: 'INVALID',
        errorCode: check.errorCode,
        detail: check.detail,
        model: outcome.model,
        usage: outcome.usage
      }
    }
  }

  try {
    await finishAiUsage(supabase, usageId, {
      status: outcome.status,
      model: outcome.status === 'FAILED' ? undefined : outcome.model,
      inputTokens: outcome.status === 'FAILED' ? undefined : outcome.usage.inputTokens,
      outputTokens: outcome.status === 'FAILED' ? undefined : outcome.usage.outputTokens,
      errorCode:
        outcome.status === 'FAILED' || outcome.status === 'INVALID' ? outcome.errorCode : undefined
    })
  } catch (error) {
    // 記錄失敗時紀錄會停在 PENDING，仍計入上限（保守做法），不影響這次回傳給使用者的結果
    console.error('[ai] 記錄摘要結果失敗', error instanceof Error ? error.message : error)
  }

  const remaining = await readRemaining(supabase, catProfile.id)

  if (outcome.status !== 'SUCCEEDED') {
    // log 只記錄狀態與錯誤代碼，不記錄輸入或摘要內容
    // 用文字記錄：物件在部分 log 收集器會被序列化成 {}，看不到原因（2026-12-04 實測）
    const reason =
      outcome.status === 'REFUSED'
        ? 'REFUSED'
        : outcome.status === 'INVALID'
          ? `INVALID ${outcome.errorCode}${outcome.detail ? ` ${outcome.detail}` : ''}`
          : `FAILED ${outcome.errorCode}`
    console.error(`[ai] 照護摘要未完成：${reason}`)
    return errorState(RETRY_MESSAGE, remaining)
  }

  const summary = resolveMedicationCodes(outcome.data, codeMap)
  try {
    const saved = await saveCareSummary(supabase, catProfile.id, summary, input.period, dataReadAt)
    revalidatePath('/')
    revalidatePath(`/report/${catProfile.id}`)
    return { status: 'success', saved, remaining }
  } catch (error) {
    // 已經產生並計次：保存失敗仍顯示這次的結果，只是離開頁面後不會留下
    console.error('[ai] 保存照護摘要失敗', error instanceof Error ? error.message : error)
    return {
      status: 'success',
      saved: {
        summary,
        periodStart: input.period.start,
        periodEnd: input.period.end,
        generatedAt: dataReadAt
      },
      message: '摘要已產生，但沒有保存成功，離開這一頁後就不會留下',
      remaining
    }
  }
}
