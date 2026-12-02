import type { UrineInflammationSigns, UrineSampleMethod, UrineTest } from '@/lib/schemas'

// 尿檢紀錄的顯示文字（ADR-011 第 3b 步）。表單選項與紀錄頁清單共用，兩邊才不會寫法不一致

export const URINE_SAMPLE_METHOD_LABELS: Record<UrineSampleMethod, string> = {
  CYSTOCENTESIS: '膀胱穿刺',
  FREE_CATCH: '自然排尿',
  CATHETER: '導尿',
  UNKNOWN: '不確定'
}

export const URINE_INFLAMMATION_SIGNS_LABELS: Record<UrineInflammationSigns, string> = {
  NONE: '沒有發炎或出血',
  PRESENT: '有發炎或出血跡象',
  UNKNOWN: '不確定'
}

// 清單上的結果，例如「USG 1.020・UPC 0.15」。USG 固定顯示 3 位小數，和報告寫法一致
export function formatUrineResults(test: Pick<UrineTest, 'usg' | 'upc'>): string {
  return [
    test.usg !== undefined ? `USG ${test.usg.toFixed(3)}` : undefined,
    test.upc !== undefined ? `UPC ${test.upc}` : undefined
  ]
    .filter((part): part is string => part !== undefined)
    .join('・')
}

// 結果下方的補充說明，例如「膀胱穿刺・有發炎或出血跡象」。不確定的項目不顯示
export function describeUrineTest(
  test: Pick<UrineTest, 'sampleMethod' | 'inflammationSigns'>
): string {
  return [
    test.sampleMethod === 'UNKNOWN' ? undefined : URINE_SAMPLE_METHOD_LABELS[test.sampleMethod],
    test.inflammationSigns === 'UNKNOWN'
      ? undefined
      : URINE_INFLAMMATION_SIGNS_LABELS[test.inflammationSigns]
  ]
    .filter((part): part is string => part !== undefined)
    .join('・')
}
