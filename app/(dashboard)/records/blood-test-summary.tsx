import { formatResultValue } from '@/lib/blood-test-results'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  BLOOD_TEST_ANALYTES,
  type BloodTest,
  type BloodTestAnalyte,
  type CatProfile
} from '@/lib/schemas'

// 紀錄區共用的小元件與格式（ADR-012）

export function formatStageNumber(stage: CatProfile['irisStage']): string {
  return `第 ${stage.replace('STAGE_', '')} 期`
}

// 腎指標一律列出，沒驗的顯示「未測」，讓使用者分得出「沒驗」和「忘了填」；
// 其他項目只列出有驗的，避免一排「未測」
const ALWAYS_SHOWN_ANALYTES: readonly BloodTestAnalyte[] = ['BUN', 'CREA', 'PHOS']

export function summarizeBloodTest(test: BloodTest): string {
  return BLOOD_TEST_ANALYTES.filter(
    (analyte) =>
      ALWAYS_SHOWN_ANALYTES.includes(analyte) ||
      test.results.some((result) => result.analyte === analyte)
  )
    .map(
      (analyte) =>
        `${BLOOD_TEST_ANALYTE_SPECS[analyte].shortLabel} ${formatResultValue(test, analyte)}`
    )
    .join('・')
}
