import type { AnalytePoint } from '@/lib/blood-test-results'

// 趨勢圖上「不同儀器或方法的點用不同形狀」（ADR-011 決策 6）。純函式，圖與圖例共用同一套對應，
// 才不會圖上是方形、圖例卻寫三角形

// 沒有記錄儀器的點維持圓點（2c 之前的資料都是這樣）；有記錄的依第一次出現的順序分配下列形狀。
// 超過 5 種儀器就從頭重複使用，實務上一隻貓很少用到這麼多台
export const UNKNOWN_INSTRUMENT_STYLE = 'circle' as const
export const INSTRUMENT_POINT_STYLES = ['rect', 'triangle', 'rectRot', 'star', 'crossRot'] as const
export type InstrumentPointStyle =
  typeof UNKNOWN_INSTRUMENT_STYLE | (typeof INSTRUMENT_POINT_STYLES)[number]

export type InstrumentStyles = {
  styleFor: (instrument: string | undefined) => InstrumentPointStyle
  // 圖例要列出的項目，依第一次出現的順序；undefined 代表「未記錄儀器」
  entries: { instrument: string | undefined; style: InstrumentPointStyle }[]
  // 圖上出現兩種以上的點（含「未記錄儀器」）時，才需要圖例與「不一定能直接比較」的說明
  hasMultiple: boolean
}

// 比對儀器時不分大小寫、忽略多餘空白：「Catalyst One」和手動輸入的「catalyst  one」是同一台
function instrumentKey(instrument: string): string {
  return instrument.trim().replace(/\s+/g, ' ').toLowerCase()
}

// seriesList 是同一張圖上的所有線，每條都依時間由舊到新排列
export function buildInstrumentStyles(seriesList: readonly AnalytePoint[][]): InstrumentStyles {
  const points = seriesList.flat().sort((a, b) => a.x.localeCompare(b.x))
  // 依第一次出現的順序；圖例顯示第一次出現的寫法
  const keys: string[] = []
  const labels: string[] = []
  let hasUnknown = false
  for (const point of points) {
    if (point.instrument === undefined) {
      hasUnknown = true
      continue
    }
    const key = instrumentKey(point.instrument)
    if (!keys.includes(key)) {
      keys.push(key)
      labels.push(point.instrument)
    }
  }

  function styleFor(instrument: string | undefined): InstrumentPointStyle {
    if (instrument === undefined) return UNKNOWN_INSTRUMENT_STYLE
    const index = keys.indexOf(instrumentKey(instrument))
    return index === -1
      ? UNKNOWN_INSTRUMENT_STYLE
      : INSTRUMENT_POINT_STYLES[index % INSTRUMENT_POINT_STYLES.length]
  }

  const entries = [
    ...labels.map((instrument) => ({ instrument, style: styleFor(instrument) })),
    ...(hasUnknown && labels.length > 0
      ? [{ instrument: undefined, style: UNKNOWN_INSTRUMENT_STYLE }]
      : [])
  ]
  return { styleFor, entries, hasMultiple: entries.length >= 2 }
}

// 換儀器的位置：同一條線上，前後兩個點都有記錄儀器、而且不同時，取後一個點的日期。
// 沒有記錄儀器的點不算換儀器，避免舊資料（沒有儀器）跟新資料之間畫出一堆線
export function findInstrumentChangeDates(seriesList: readonly AnalytePoint[][]): string[] {
  const dates = new Set<string>()
  for (const series of seriesList) {
    let previous: string | undefined
    for (const point of series) {
      if (point.instrument === undefined) continue
      const key = instrumentKey(point.instrument)
      if (previous !== undefined && key !== previous) dates.add(point.x)
      previous = key
    }
  }
  return [...dates].sort()
}

// 提示框裡，數值下面的補充說明：儀器與這份報告的檢驗室參考區間
export function describePointDetails(point: AnalytePoint): string[] {
  const lines: string[] = []
  if (point.instrument) lines.push(`儀器：${point.instrument}`)
  if (point.referenceRangeText) {
    const source = point.instrument ?? point.hospitalName ?? '報告'
    const unit = point.rawUnit ? ` ${point.rawUnit}` : ''
    lines.push(`檢驗室參考區間（${source}）：${point.referenceRangeText}${unit}`)
  }
  return lines
}
