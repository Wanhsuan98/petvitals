import type { BloodPressureMethod, BloodPressureReading, BloodPressureSetting } from '@/lib/schemas'

// 血壓紀錄的顯示文字（ADR-011 第 3a 步）。表單選項與紀錄頁清單共用，兩邊才不會寫法不一致

export const BLOOD_PRESSURE_METHOD_LABELS: Record<BloodPressureMethod, string> = {
  DOPPLER: '都卜勒',
  OSCILLOMETRIC: '示波法',
  UNKNOWN: '不確定'
}

export const BLOOD_PRESSURE_SETTING_LABELS: Record<BloodPressureSetting, string> = {
  CLINIC: '在醫院量',
  HOME: '在家量'
}

// 清單上收縮壓後面的補充說明，例如「平均 5 次・都卜勒・在醫院量」。測量方式不確定時不顯示
export function describeBloodPressureReading(
  reading: Pick<BloodPressureReading, 'readingCount' | 'method' | 'setting'>
): string {
  return [
    reading.readingCount !== undefined && reading.readingCount > 1
      ? `平均 ${reading.readingCount} 次`
      : undefined,
    reading.method === 'UNKNOWN' ? undefined : BLOOD_PRESSURE_METHOD_LABELS[reading.method],
    BLOOD_PRESSURE_SETTING_LABELS[reading.setting]
  ]
    .filter((part): part is string => part !== undefined)
    .join('・')
}
