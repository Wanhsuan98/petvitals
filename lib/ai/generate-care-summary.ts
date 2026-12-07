import 'server-only'

import type Anthropic from '@anthropic-ai/sdk'

import { AI_FALLBACK_BETA, AI_MODEL, toFailureCode, type AiCallOutcome } from './anthropic'
import type { CareSummaryInput } from './care-summary-input'
import {
  CARE_SUMMARY_JSON_SCHEMA,
  CareSummaryOutputSchema,
  type CareSummaryOutput
} from './care-summary-output'
import { buildCareSummaryUserMessage, CARE_SUMMARY_SYSTEM_PROMPT } from './care-summary-prompt'

// 把去識別化的照護資料送給 Claude，取回固定格式的摘要。
// 這裡只檢查格式；內容檢查（系統提示、禁用寫法、用藥代號）由呼叫端用 checkCareSummaryOutput 做
export async function generateCareSummary(
  client: Anthropic,
  input: CareSummaryInput
): Promise<AiCallOutcome<CareSummaryOutput>> {
  let response: Anthropic.Beta.BetaMessage
  try {
    response = await client.beta.messages.create(
      {
        model: AI_MODEL,
        // adaptive thinking 的思考 token 也算在 max_tokens 裡；輸出本身約一兩千個 token
        max_tokens: 16000,
        betas: [AI_FALLBACK_BETA],
        fallbacks: 'default',
        output_config: {
          // 要把數字整理成白話並挑出值得問的問題，比抄寫需要多一點推理（ADR-010）
          effort: 'medium',
          format: { type: 'json_schema', schema: CARE_SUMMARY_JSON_SCHEMA }
        },
        system: CARE_SUMMARY_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildCareSummaryUserMessage(JSON.stringify(input)) }]
      },
      // 不重試：一次約半分鐘，逾時（45 秒）後再重試會超過頁面的 maxDuration（60 秒），
      // 平台中斷時使用紀錄會停在 PENDING 而被計次（2026-12-07 審查）。失敗時讓使用者自己再按一次
      { maxRetries: 0 }
    )
  } catch (error) {
    return { status: 'FAILED', errorCode: toFailureCode(error) }
  }

  const model = response.model
  const usage = {
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens
  }

  // 一定要先看 stop_reason 再讀 content：拒答時 content 可能是空的
  if (response.stop_reason === 'refusal') return { status: 'REFUSED', model, usage }
  if (response.stop_reason === 'max_tokens') {
    return { status: 'INVALID', errorCode: 'TRUNCATED', model, usage }
  }

  const text = response.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')

  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { status: 'INVALID', errorCode: 'SCHEMA_MISMATCH', model, usage }
  }

  const parsed = CareSummaryOutputSchema.safeParse(json)
  if (!parsed.success) {
    // 只記錄不符合的欄位位置與錯誤種類，不記錄內容
    const detail = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.')}:${issue.code}`)
      .join(',')
    return { status: 'INVALID', errorCode: 'SCHEMA_MISMATCH', detail, model, usage }
  }

  return { status: 'SUCCEEDED', data: parsed.data, model, usage }
}
