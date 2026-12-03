// 摘要卡片右側的小趨勢線（紀錄摘要頁、首頁體重卡片），只表達走向，數值寫在卡片上；對輔助技術隱藏
export function Sparkline({ values, color }: { values: readonly number[]; color: string }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const points = values
    .map((value, index) => {
      const x = 2 + (index / (values.length - 1)) * 60
      const y = 28 - ((value - min) / span) * 24
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg width="64" height="32" viewBox="0 0 64 32" aria-hidden="true" className="shrink-0">
      <polyline
        points={points}
        fill="none"
        style={{ stroke: color }}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
