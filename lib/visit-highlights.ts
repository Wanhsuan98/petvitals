import { findLatestResult } from '@/lib/blood-test-results'
import { evaluatePhosphorusStatus, evaluateStageHint } from '@/lib/clinical'
import type { BloodPressureSubstageSummary, ProteinuriaSubstageSummary } from '@/lib/iris-substage'
import type { BloodTest, CatProfile, DailyCareLog } from '@/lib/schemas'
import { toLocalDateString } from '@/lib/utils'

// 回診報告上半部「需要留意」（ADR-019）：完全由 App 的規則算出，不用 AI，打開就是最新的。
// 白話說明只寫「可以請獸醫說明什麼」，不寫診斷、預後或治療建議（同 ADR-010 的用語限制）

// alert：紅色；caution：黃色。血壓與尿蛋白沿用子分期色帶的顏色（rgb）
export type HighlightTone = 'alert' | 'caution'

export interface VisitHighlight {
  key: 'PHOSPHORUS' | 'STAGE_HINT' | 'WEIGHT' | 'BLOOD_PRESSURE' | 'URINE_PROTEIN'
  title: string
  chip: string
  tone: HighlightTone
  // 有值時標籤底色用這個顏色（和紀錄頁的子分期標籤一致）
  chipRgb?: string
  detail: string
  explanation: string
}

export interface VisitHighlights {
  attention: VisitHighlight[]
  // 沒有問題的項目，收成一行 ✓
  normal: { title: string; text: string }[]
  // 沒有紀錄的項目
  missing: string[]
}

const WEIGHT_WINDOW_DAYS = 7

const STAGE_LABELS: Record<CatProfile['irisStage'], string> = {
  STAGE_1: '第 1 期',
  STAGE_2: '第 2 期',
  STAGE_3: '第 3 期',
  STAGE_4: '第 4 期'
}

// YYYY-MM-DD → MM/DD
export function formatMonthDay(date: string): string {
  return date.slice(5).replace('-', '/')
}

function countRecentWeights(logs: readonly DailyCareLog[], today: string): number {
  const cutoffDate = new Date(`${today}T00:00:00`)
  cutoffDate.setDate(cutoffDate.getDate() - (WEIGHT_WINDOW_DAYS - 1))
  const cutoff = toLocalDateString(cutoffDate)
  return logs.filter((log) => typeof log.weightKg === 'number' && log.date >= cutoff).length
}

function latestWeightKg(logs: readonly DailyCareLog[]): number | undefined {
  let latest: DailyCareLog | undefined
  for (const log of logs) {
    if (typeof log.weightKg !== 'number') continue
    if (!latest || log.recordedAt.localeCompare(latest.recordedAt) > 0) latest = log
  }
  return latest?.weightKg
}

export function buildVisitHighlights({
  irisStage,
  bloodTests,
  bloodPressure,
  proteinuria,
  dailyCareLogs,
  weightAlert,
  today
}: {
  irisStage: CatProfile['irisStage']
  bloodTests: readonly BloodTest[]
  bloodPressure: BloodPressureSubstageSummary
  proteinuria: ProteinuriaSubstageSummary
  dailyCareLogs: readonly DailyCareLog[]
  weightAlert: { isAlert: boolean; dropRate: number }
  // 裝置本地日期；還沒取得時為空字串，體重這一項先不判斷
  today: string
}): VisitHighlights {
  const attention: VisitHighlight[] = []
  const normal: VisitHighlights['normal'] = []
  const missing: string[] = []
  const stageLabel = STAGE_LABELS[irisStage]

  // 血磷：看全部資料裡最新的一筆，和報告的最新血磷卡片一致
  const phosphorus = findLatestResult(bloodTests, 'PHOS')
  if (!phosphorus) {
    missing.push('血磷')
  } else {
    const { status, target } = evaluatePhosphorusStatus(irisStage, phosphorus.value)
    const detail = `${formatMonthDay(phosphorus.test.testDate)}・${stageLabel}的控制目標 ${target.min}–${target.max} mg/dL`
    if (status === 'HIGH' || status === 'LOW') {
      attention.push({
        key: 'PHOSPHORUS',
        title: `血磷 ${phosphorus.value} mg/dL`,
        chip: status === 'HIGH' ? '偏高' : '偏低',
        tone: 'alert',
        detail,
        explanation:
          status === 'HIGH'
            ? '血磷是腎貓長期追蹤的指標之一。可以請獸醫說明目前的數值代表什麼，以及照護上是否需要調整。'
            : '血磷太低也需要留意。可以請獸醫說明目前的數值代表什麼，以及照護上是否需要調整。'
      })
    } else if (status === 'INVALID') {
      attention.push({
        key: 'PHOSPHORUS',
        title: '血磷',
        chip: '數值無效',
        tone: 'caution',
        detail: formatMonthDay(phosphorus.test.testDate),
        explanation: '這筆血磷數值無效，請到紀錄頁編輯這筆血檢，改成報告上的數值。'
      })
    } else {
      normal.push({ title: '血磷', text: `${phosphorus.value} mg/dL，在${stageLabel}的控制目標內` })
    }
  }

  // 分期提示：肌酸酐、SDMA 各自最新的一筆落在比目前設定更高的分期範圍時提示（不會自動改分期）
  const creatinine = findLatestResult(bloodTests, 'CREA')
  const sdma = findLatestResult(bloodTests, 'SDMA')
  if (creatinine || sdma) {
    const hint = evaluateStageHint(irisStage, { creatinine: creatinine?.value, sdma: sdma?.value })
    if (hint.shouldSuggestReview) {
      const markerDetails = hint.markers.flatMap((marker) => {
        const latest = marker === 'creatinine' ? creatinine : sdma
        if (!latest) return []
        return marker === 'creatinine'
          ? [`${formatMonthDay(latest.test.testDate)} 肌酸酐 ${latest.value} mg/dL`]
          : [`${formatMonthDay(latest.test.testDate)} SDMA ${latest.value} µg/dL`]
      })
      attention.push({
        key: 'STAGE_HINT',
        title: '分期提示',
        chip: '需確認',
        tone: 'caution',
        detail: `${markerDetails.join('、')}・落在 IRIS ${STAGE_LABELS[hint.suggestedStage]}範圍`,
        explanation: `App 設定的是${stageLabel}，但最近的血檢落在較高的範圍。單次數值不能決定分期，可以請獸醫確認目前的分期。`
      })
    } else {
      normal.push({ title: '分期', text: '最近的血檢沒有落在比設定更高的分期範圍' })
    }
  }

  // 體重：和首頁、報告的體重警報同一套規則（近 7 天下滑 3% 以上）
  if (today) {
    if (weightAlert.isAlert) {
      attention.push({
        key: 'WEIGHT',
        title: '體重',
        chip: `下滑 ${weightAlert.dropRate}%`,
        tone: 'alert',
        detail: `近 ${WEIGHT_WINDOW_DAYS} 天`,
        explanation: '體重在短時間內下滑，建議優先讓獸醫知道，可以請獸醫一起看近期的體重紀錄。'
      })
    } else {
      // 體重警報要比較窗口內的兩筆以上；只有一筆時說清楚，不寫成「沒有紀錄」
      const recentCount = countRecentWeights(dailyCareLogs, today)
      if (recentCount >= 2) {
        const weight = latestWeightKg(dailyCareLogs)
        normal.push({
          title: '體重',
          text: `近 ${WEIGHT_WINDOW_DAYS} 天沒有明顯下滑${weight !== undefined ? `（${weight} kg）` : ''}`
        })
      } else {
        missing.push(
          recentCount === 1
            ? `近 ${WEIGHT_WINDOW_DAYS} 天體重（只有 1 筆，無法比較）`
            : `近 ${WEIGHT_WINDOW_DAYS} 天體重`
        )
      }
    }
  }

  // 血壓：只看醫院量的最新一筆（ADR-011 第 3c 步）
  const latestPressure = bloodPressure.latest
  if (!latestPressure) {
    missing.push('血壓（醫院量）')
  } else if (latestPressure.band.substage === 'NORMOTENSIVE') {
    normal.push({ title: '血壓', text: `${latestPressure.systolicMmHg} mmHg，在正常區間` })
  } else {
    attention.push({
      key: 'BLOOD_PRESSURE',
      title: `血壓 ${latestPressure.systolicMmHg} mmHg`,
      chip: latestPressure.band.label,
      tone: latestPressure.band.substage === 'PREHYPERTENSIVE' ? 'caution' : 'alert',
      chipRgb: latestPressure.band.rgb,
      detail: `${formatMonthDay(latestPressure.date)} 醫院量・共 ${bloodPressure.clinicCount} 次${latestPressure.isTreating ? '・治療中' : ''}`,
      explanation:
        latestPressure.band.substage === 'PREHYPERTENSIVE'
          ? 'IRIS 依多次量測判斷血壓分級。可以問獸醫之後要不要定期量、多久量一次。'
          : 'IRIS 依多次量測判斷血壓分級。可以請獸醫說明這次的數值代表什麼，以及之後多久量一次。'
    })
  }

  // 尿蛋白：只看有驗 UPC 的尿檢
  const latestUpc = proteinuria.latest
  if (!latestUpc) {
    missing.push('尿蛋白（UPC）')
  } else if (latestUpc.band.substage === 'NON_PROTEINURIC') {
    normal.push({ title: '尿蛋白', text: `UPC ${latestUpc.upc}，無蛋白尿` })
  } else {
    const hasInflammation = latestUpc.inflammationSigns === 'PRESENT'
    attention.push({
      key: 'URINE_PROTEIN',
      title: `尿蛋白 UPC ${latestUpc.upc}`,
      chip: latestUpc.band.label,
      tone: latestUpc.band.substage === 'BORDERLINE' ? 'caution' : 'alert',
      chipRgb: latestUpc.band.rgb,
      detail: `${formatMonthDay(latestUpc.date)}・共 ${proteinuria.count} 次${latestUpc.isTreating ? '・治療中' : ''}`,
      explanation: `${hasInflammation ? '這次尿檢有發炎或出血跡象，數值可能偏高。' : ''}IRIS 依多次檢驗判斷尿蛋白分級。可以請獸醫說明這次的結果，以及多久再驗一次。`
    })
  }

  return { attention, normal, missing }
}
