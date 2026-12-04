'use client'

import {
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  TimeScale,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type Plugin,
  type TooltipItem
} from 'chart.js'
import 'chartjs-adapter-date-fns'
import { Line } from 'react-chartjs-2'

import { getPhosphorusTarget, type WeightFluidTrendPoint } from '@/lib/clinical'
import { getResultValue, toAnalyteSeries, type AnalytePoint } from '@/lib/blood-test-results'
import { BLOOD_PRESSURE_SUBSTAGE_BANDS, PROTEINURIA_SUBSTAGE_BANDS } from '@/lib/iris-substage'
import type { OtherTrendAnalyte } from '@/lib/analyte-trends'
import {
  BLOOD_TEST_ANALYTE_SPECS,
  type BloodPressureReading,
  type BloodTest,
  type BloodTestAnalyte,
  type CatProfile,
  type UrineTest
} from '@/lib/schemas'

import {
  buildInstrumentStyles,
  describePointDetails,
  findInstrumentChangeDates,
  type InstrumentPointStyle,
  type InstrumentStyles
} from './instrument-styles'

ChartJS.register(TimeScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

// 紀錄頁的三張趨勢圖（見 docs/01-requirements/dashboard.md、ADR-009）。
// 橫軸一律是時間軸：資料點依實際日期間距排列，隔 1 個月與隔 3 個月的血檢不會被畫成等距
type TimePoint = { x: string; y: number | null }
type TimeLineData = ChartData<'line', TimePoint[]>

const COLORS = {
  weight: '#557a63',
  fluid: '#c98255',
  creatinine: '#c98255',
  sdma: '#557a63',
  phosphorus: '#d4a84f',
  limit: '#b4463c',
  // 下限用中性灰，跟上限的紅色區分：偏低同樣要留意，但不是同一條線
  lowerLimit: '#7a7a72',
  // 血壓與 UPC 的線要和綠、黃、橘、紅的子分期色帶分得開，用深藍
  bloodPressure: '#2f6f8f',
  upc: '#2f6f8f',
  // 其他血檢項目（ADR-017）：一次只畫一個項目，沒有色帶，沿用同一個深藍
  otherAnalyte: '#2f6f8f',
  // 空心點的填色：卡片底色
  hollowPoint: '#fffcf7'
}

// 資料點超過這個數量就不畫圓點，避免擠成一團；點擊或滑過仍會顯示該日期的數值
const MAX_POINTS_WITH_MARKERS = 60

function pointRadiusFor(pointCount: number): number {
  return pointCount > MAX_POINTS_WITH_MARKERS ? 0 : 3
}

const TIME_AXIS: NonNullable<ChartOptions<'line'>['scales']>[string] = {
  type: 'time',
  time: {
    tooltipFormat: 'yyyy-MM-dd',
    displayFormats: { day: 'M/d', week: 'M/d', month: 'yyyy/M', quarter: 'yyyy/M', year: 'yyyy' }
  },
  ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6 }
}

function isAnalytePoint(raw: unknown): raw is AnalytePoint {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    'x' in raw &&
    typeof raw.x === 'string' &&
    'y' in raw &&
    typeof raw.y === 'number'
  )
}

function pointDetailsForTooltip(item: TooltipItem<'line'>): string[] {
  return isAnalytePoint(item.raw) ? describePointDetails(item.raw) : []
}

// 有不同儀器時，點放大一點，方形、三角形才看得出形狀
const INSTRUMENT_POINT_RADIUS = 4

function instrumentPointOptions(
  series: AnalytePoint[],
  styles: InstrumentStyles,
  radius: number
): { pointStyle: InstrumentPointStyle[]; pointRadius: number } {
  return {
    pointStyle: series.map((point) => styles.styleFor(point.instrument)),
    pointRadius: radius > 0 && styles.hasMultiple ? INSTRUMENT_POINT_RADIUS : radius
  }
}

// 換儀器的位置畫一條淡色垂直虛線，提醒前後的數值不一定能直接比較（ADR-011 決策 6）
function instrumentChangePlugin(dates: readonly string[]): Plugin<'line'> {
  return {
    id: 'instrumentChange',
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart
      const xScale = scales.x
      if (!xScale) return
      ctx.save()
      ctx.strokeStyle = 'rgba(96, 102, 95, 0.45)'
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      for (const date of dates) {
        const value = xScale.parse(date)
        if (typeof value !== 'number') continue
        const x = xScale.getPixelForValue(value)
        if (x < chartArea.left || x > chartArea.right) continue
        ctx.beginPath()
        ctx.moveTo(x, chartArea.top)
        ctx.lineTo(x, chartArea.bottom)
        ctx.stroke()
      }
      ctx.restore()
    }
  }
}

// 回診報告用的圖（ADR-014）：不播動畫，列印時不會印到畫到一半的線；比例較扁，A4 一頁放得下；
// 至少用 2 倍解析度繪製，列印時縮放到欄寬仍然清楚（Chart.js 4 不會在列印前自動重繪）；
// 螢幕倍率更高（例如 3 倍的手機）時照螢幕倍率，畫面不會比紀錄頁的圖模糊
const MIN_REPORT_PIXEL_RATIO = 2

function reportChartOptions(): ChartOptions<'line'> {
  // 圖表只在瀏覽器繪製；伺服器渲染時沒有 window，倍率不影響輸出的 HTML
  const screenRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio
  return {
    animation: false,
    aspectRatio: 2.6,
    devicePixelRatio: Math.max(screenRatio, MIN_REPORT_PIXEL_RATIO)
  }
}

function baseOptions(
  scales: NonNullable<ChartOptions<'line'>['scales']>,
  isForReport = false
): ChartOptions<'line'> {
  return {
    ...(isForReport ? reportChartOptions() : {}),
    responsive: true,
    // 點在任何位置都顯示同一日期的所有數值，資料點沒有圓點時也能查看
    interaction: { mode: 'index', intersect: false },
    // monotone 曲線不會在兩個資料點之間「過衝」：預設算法在數值急升急降時會畫出比實際更高或
    // 更低的弧線，等於在沒有檢驗的日期畫出不存在的數值，不適合臨床數據
    elements: { line: { cubicInterpolationMode: 'monotone' } },
    plugins: {
      legend: { position: 'top' },
      // 血檢的點在數值下方補上儀器與檢驗室參考區間（ADR-011 決策 6）；體重與輸液的點沒有這些資料
      tooltip: { callbacks: { afterLabel: pointDetailsForTooltip } }
    },
    scales: { x: TIME_AXIS, ...scales }
  }
}

// IRIS 貓的肌酸酐分期區間（mg/dL），切點與 evaluateStageHint 一致：
// 小於下一期下限就算前一期（例如 2.85 歸第 2 期），來源見 docs/99-reference/iris.md
// range 是圖例顯示用的 IRIS 原文區間（第 2 期寫 1.6–2.8，不是切點 2.9）。
// 顏色拆成 rgb 與透明度：圖上色帶要淡，才不會蓋過資料線；圖例的小色塊同色相但較濃，否則縮小後看不出顏色
const CREATININE_STAGE_BANDS = [
  // 綠 → 黃 → 橘 → 紅，相鄰兩期的顏色要拉得夠開，否則看不出分界
  { label: '1期', range: '< 1.6', from: 0, to: 1.6, rgb: '85, 160, 110', alpha: 0.12 },
  { label: '2期', range: '1.6–2.8', from: 1.6, to: 2.9, rgb: '235, 200, 80', alpha: 0.2 },
  { label: '3期', range: '2.9–5.0', from: 2.9, to: 5.0, rgb: '230, 130, 60', alpha: 0.2 },
  {
    label: '4期',
    range: '> 5.0',
    from: 5.0,
    to: Number.POSITIVE_INFINITY,
    rgb: '200, 60, 50',
    alpha: 0.18
  }
]

const LEGEND_SWATCH_ALPHA = 0.55

// SDMA 用虛線，提醒不要拿 SDMA 線去對肌酸酐的色帶；圖例共用同一組虛線樣式
const SDMA_LINE_DASH = [6, 4] as const

// 在資料線之前畫背景色帶，色帶左上角標示分期或子分期。肌酸酐分期、血壓與蛋白尿子分期共用
interface ChartBand {
  label: string
  from: number
  to: number
  rgb: string
  alpha?: number
}

const DEFAULT_BAND_ALPHA = 0.16

function stageBandsPlugin(id: string, bands: readonly ChartBand[]): Plugin<'line'> {
  return {
    id,
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart
      const yScale = scales.y
      if (!yScale) return

      ctx.save()
      for (const band of bands) {
        if (band.from >= yScale.max || band.to <= yScale.min) continue
        const top = yScale.getPixelForValue(Math.min(band.to, yScale.max))
        const bottom = yScale.getPixelForValue(Math.max(band.from, yScale.min))
        ctx.fillStyle = `rgba(${band.rgb}, ${band.alpha ?? DEFAULT_BAND_ALPHA})`
        ctx.fillRect(chartArea.left, top, chartArea.right - chartArea.left, bottom - top)
        if (bottom - top >= 14) {
          ctx.fillStyle = 'rgba(60, 60, 60, 0.55)'
          ctx.font = '11px sans-serif'
          ctx.textBaseline = 'top'
          ctx.fillText(band.label, chartArea.left + 4, top + 2)
        }
      }
      ctx.restore()
    }
  }
}

const creatinineBandsPlugin = stageBandsPlugin('creatinineStageBands', CREATININE_STAGE_BANDS)
const bloodPressureBandsPlugin = stageBandsPlugin(
  'bloodPressureSubstageBands',
  BLOOD_PRESSURE_SUBSTAGE_BANDS
)
const proteinuriaBandsPlugin = stageBandsPlugin(
  'proteinuriaSubstageBands',
  PROTEINURIA_SUBSTAGE_BANDS
)

// 血磷上限虛線：畫成橫跨整個圖的水平線，只有一筆血檢時也看得到
// 腎病控制目標的上下限虛線：上限依目前分期（紅色長虛線），下限 2.7 各期相同（灰色短點線）。
// 圖上的線與圖下方的圖例共用這組樣式，改一邊另一邊會跟著變，不會對不起來
const PHOSPHORUS_LIMIT_LINE_STYLES = {
  upper: { color: COLORS.limit, dash: [6, 4] },
  lower: { color: COLORS.lowerLimit, dash: [2, 3] }
} as const

function phosphorusLimitPlugin(target: { min: number; max: number }): Plugin<'line'> {
  const lines = [
    { value: target.max, ...PHOSPHORUS_LIMIT_LINE_STYLES.upper },
    { value: target.min, ...PHOSPHORUS_LIMIT_LINE_STYLES.lower }
  ]
  return {
    id: 'phosphorusLimit',
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart
      const yScale = scales.y
      if (!yScale) return
      for (const line of lines) {
        const y = yScale.getPixelForValue(line.value)
        ctx.save()
        ctx.strokeStyle = line.color
        ctx.lineWidth = 1.5
        ctx.setLineDash([...line.dash])
        ctx.beginPath()
        ctx.moveTo(chartArea.left, y)
        ctx.lineTo(chartArea.right, y)
        ctx.stroke()
        ctx.restore()
      }
    }
  }
}

export function WeightFluidChart({
  points,
  isWeekly
}: {
  points: WeightFluidTrendPoint[]
  isWeekly: boolean
}) {
  const radius = pointRadiusFor(points.length)
  const data: TimeLineData = {
    datasets: [
      {
        label: isWeekly ? '體重（每週最後一筆，kg）' : '體重 (kg)',
        data: points.map((point) => ({ x: point.date, y: point.weightKg ?? null })),
        yAxisID: 'y',
        borderColor: COLORS.weight,
        backgroundColor: COLORS.weight,
        pointRadius: radius,
        tension: 0.2,
        // 沒量體重的日子跳過、把前後連起來，不讓線斷成一段一段
        spanGaps: true
      },
      {
        label: isWeekly ? '輸液量（每週的每日平均，ml）' : '輸液量（7 天平均，ml）',
        data: points.map((point) => ({ x: point.date, y: point.fluidAvgMl ?? null })),
        yAxisID: 'y1',
        borderColor: COLORS.fluid,
        backgroundColor: COLORS.fluid,
        pointRadius: radius,
        tension: 0.2
      }
    ]
  }

  return (
    <Line
      // react-chartjs-2 預設把 canvas 標成 role="img"，要給名稱螢幕閱讀器才知道是哪張圖
      aria-label={
        isWeekly ? '體重與輸液量趨勢圖，每週一個資料點' : '體重與輸液量趨勢圖，輸液量為 7 天平均'
      }
      data={data}
      options={baseOptions({
        y: { type: 'linear', position: 'left', title: { display: true, text: 'kg' } },
        y1: {
          type: 'linear',
          position: 'right',
          min: 0,
          title: { display: true, text: 'ml' },
          grid: { drawOnChartArea: false }
        }
      })}
    />
  )
}

// 每個項目只畫有數值的檢驗：未測的不畫成 0，線也直接連到下一個有驗的點（ADR-011）
export function KidneyMarkersChart({
  tests,
  isForReport = false
}: {
  tests: BloodTest[]
  isForReport?: boolean
}) {
  const creatinineSeries = toAnalyteSeries(tests, 'CREA')
  const sdmaSeries = toAnalyteSeries(tests, 'SDMA')
  const hasSdma = sdmaSeries.length > 0
  // 期間內可能只驗過其中一項，圖的名稱只列出真的有畫出來的線
  const chartName = [
    ...(creatinineSeries.length > 0 ? ['肌酸酐'] : []),
    ...(hasSdma ? ['SDMA'] : [])
  ].join('與 ')
  const radius = pointRadiusFor(Math.max(creatinineSeries.length, sdmaSeries.length))
  const instrumentStyles = buildInstrumentStyles([creatinineSeries, sdmaSeries])
  const changeDates = findInstrumentChangeDates([creatinineSeries, sdmaSeries])
  const maxCreatinine = Math.max(0, ...creatinineSeries.map((point) => point.y))

  const data: TimeLineData = {
    datasets: [
      {
        label: '肌酸酐 (mg/dL)',
        data: creatinineSeries,
        yAxisID: 'y',
        borderColor: COLORS.creatinine,
        backgroundColor: COLORS.creatinine,
        ...instrumentPointOptions(creatinineSeries, instrumentStyles, radius),
        tension: 0.2
      },
      ...(hasSdma
        ? [
            {
              label: 'SDMA (µg/dL)',
              data: sdmaSeries,
              yAxisID: 'y1',
              borderColor: COLORS.sdma,
              backgroundColor: COLORS.sdma,
              // 虛線：背景色帶只對應左軸的肌酸酐，SDMA 的分期切點不同，
              // 用不同線型提醒不要拿 SDMA 線去對色帶
              borderDash: [...SDMA_LINE_DASH],
              ...instrumentPointOptions(sdmaSeries, instrumentStyles, radius),
              tension: 0.2
            }
          ]
        : [])
    ]
  }

  return (
    <Line
      // plugins 只在建立圖表時讀取一次：換儀器的位置改變時用 key 重建圖表，垂直線才會跟著更新
      key={changeDates.join(',')}
      aria-label={`${chartName}趨勢圖，背景色帶為肌酸酐的 IRIS 分期區間${instrumentStyles.hasMultiple ? '，不同儀器用不同形狀的點' : ''}，各次數值請見下方清單`}
      data={data}
      plugins={[creatinineBandsPlugin, instrumentChangePlugin(changeDates)]}
      options={baseOptions(
        {
          // 至少顯示到第 3 期的範圍，讓使用者看得出目前離下一期多遠
          y: {
            type: 'linear',
            position: 'left',
            min: 0,
            suggestedMax: Math.max(3.5, maxCreatinine + 0.5),
            title: { display: true, text: '肌酸酐 (mg/dL)' }
          },
          ...(hasSdma
            ? {
                y1: {
                  type: 'linear' as const,
                  position: 'right' as const,
                  min: 0,
                  title: { display: true, text: 'SDMA (µg/dL)' },
                  grid: { drawOnChartArea: false }
                }
              }
            : {})
        },
        isForReport
      )}
    />
  )
}

export function PhosphorusChart({
  tests,
  irisStage,
  isForReport = false
}: {
  tests: BloodTest[]
  irisStage: CatProfile['irisStage']
  isForReport?: boolean
}) {
  const target = getPhosphorusTarget(irisStage)
  const phosphorusSeries = toAnalyteSeries(tests, 'PHOS')
  const maxPhosphorus = Math.max(0, ...phosphorusSeries.map((point) => point.y))
  const instrumentStyles = buildInstrumentStyles([phosphorusSeries])
  const changeDates = findInstrumentChangeDates([phosphorusSeries])

  const data: TimeLineData = {
    datasets: [
      {
        label: '血磷 (mg/dL)',
        data: phosphorusSeries,
        yAxisID: 'y',
        borderColor: COLORS.phosphorus,
        backgroundColor: COLORS.phosphorus,
        ...instrumentPointOptions(
          phosphorusSeries,
          instrumentStyles,
          pointRadiusFor(phosphorusSeries.length)
        ),
        tension: 0.2
      }
    ]
  }

  return (
    <Line
      // plugins 只在建立圖表時讀取一次：分期（上限）或換儀器的位置改變時用 key 重建圖表，線才會跟著更新
      key={`${target.max}|${changeDates.join(',')}`}
      aria-label={`血磷趨勢圖，虛線為目前分期的腎病控制目標 ${target.min}–${target.max} mg/dL${instrumentStyles.hasMultiple ? '，不同儀器用不同形狀的點' : ''}，各次數值請見下方清單`}
      data={data}
      plugins={[phosphorusLimitPlugin(target), instrumentChangePlugin(changeDates)]}
      options={baseOptions(
        {
          // 上下限虛線一定要在圖內（min 0 已涵蓋下限）
          y: {
            type: 'linear',
            position: 'left',
            min: 0,
            suggestedMax: Math.max(target.max, maxPhosphorus) + 1,
            title: { display: true, text: '血磷 (mg/dL)' }
          }
        },
        isForReport
      )}
    />
  )
}

// 圖例前面的小段線條，畫成和圖上一樣的顏色與虛線樣式：不必只靠顏色分辨（色弱也看得出長虛線／短點線）
function LineSwatch({ color, dash }: { color: string; dash: readonly number[] }) {
  return (
    <svg width="28" height="8" viewBox="0 0 28 8" aria-hidden="true" className="shrink-0">
      <line
        x1="0"
        y1="4"
        x2="28"
        y2="4"
        stroke={color}
        strokeWidth="2"
        strokeDasharray={dash.join(' ')}
      />
    </svg>
  )
}

// 血磷圖下方的圖例：一條線一行，較長的解釋收進可展開的區塊，避免說明文字擠成一大段
export function PhosphorusLimitLegend({
  irisStage,
  stageLabel
}: {
  irisStage: CatProfile['irisStage']
  stageLabel: string
}) {
  const target = getPhosphorusTarget(irisStage)
  return (
    <div className="space-y-2 text-xs text-muted-foreground">
      <ul className="space-y-1">
        <li className="flex items-center gap-2">
          <LineSwatch {...PHOSPHORUS_LIMIT_LINE_STYLES.upper} />
          <span>{`控制目標上限 ${target.max} mg/dL（目前設定的${stageLabel}）`}</span>
        </li>
        <li className="flex items-center gap-2">
          <LineSwatch {...PHOSPHORUS_LIMIT_LINE_STYLES.lower} />
          <span>{`控制目標下限 ${target.min} mg/dL（IRIS 建議，各期相同）`}</span>
        </li>
      </ul>
      <details>
        <summary className="cursor-pointer">控制目標和報告上的參考區間有什麼不同？</summary>
        <div className="mt-1 space-y-1 pl-4 leading-relaxed">
          <p>
            報告上的「檢驗室參考區間」是一般健康貓的範圍；「腎病控制目標」是 IRIS 2026
            依分期給腎貓的治療目標，兩者用途不同。
          </p>
          <p>上限依目前設定的分期畫出。較早的檢驗若在不同分期時做的，上限不代表當時的目標。</p>
        </div>
      </details>
    </div>
  )
}

// 腎指標圖下方的圖例：色帶用和圖上相同顏色的色塊對應各期區間，SDMA 用相同的虛線樣式；
// 判讀注意事項收進可展開的區塊，避免說明文字擠成一大段
export function KidneyMarkersLegend({ tests }: { tests: BloodTest[] }) {
  const hasSdma = tests.some((test) => getResultValue(test, 'SDMA') !== undefined)
  return (
    <div className="space-y-2 text-xs text-muted-foreground">
      <div className="space-y-1">
        <p>背景色帶：肌酸酐的 IRIS 分期區間（貓，mg/dL）</p>
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          {CREATININE_STAGE_BANDS.map((band) => (
            <li key={band.label} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-5 shrink-0 rounded-[2px]"
                style={{ backgroundColor: `rgba(${band.rgb}, ${LEGEND_SWATCH_ALPHA})` }}
              />
              <span>{`${band.label} ${band.range}`}</span>
            </li>
          ))}
        </ul>
      </div>
      {hasSdma && (
        <p className="flex items-center gap-2">
          <LineSwatch color={COLORS.sdma} dash={SDMA_LINE_DASH} />
          <span>SDMA（右軸，µg/dL）的分期切點不同，請勿對照色帶</span>
        </p>
      )}
      <details>
        <summary className="cursor-pointer">怎麼看這張圖？</summary>
        <div className="mt-1 space-y-1 pl-4 leading-relaxed">
          <p>色帶是 IRIS 的參考區間，僅供參考。單次數值不能決定分期，分期需由獸醫師判斷。</p>
          <p>BUN 受飲食與脫水影響較大，沒有畫進圖表，數值請見血檢報告。</p>
        </div>
      </details>
    </div>
  )
}

// 其他血檢項目的趨勢（ADR-017）：一次一個項目，用該項目自己的單位與刻度。
// 不畫參考區間色帶：各檢驗室、儀器的參考區間不同，參考區間放在提示框（報告原文）。
// 沿用腎指標與血磷圖的儀器形狀與換儀器垂直線（ADR-011 決策 6）
export function AnalyteTrendChart({
  tests,
  analyte
}: {
  tests: BloodTest[]
  analyte: OtherTrendAnalyte
}) {
  const spec = BLOOD_TEST_ANALYTE_SPECS[analyte]
  const series = toAnalyteSeries(tests, analyte)
  const instrumentStyles = buildInstrumentStyles([series])
  const changeDates = findInstrumentChangeDates([series])

  const data: TimeLineData = {
    datasets: [
      {
        label: `${spec.label} (${spec.unit})`,
        data: series,
        yAxisID: 'y',
        borderColor: COLORS.otherAnalyte,
        backgroundColor: COLORS.otherAnalyte,
        ...instrumentPointOptions(series, instrumentStyles, pointRadiusFor(series.length)),
        tension: 0.2
      }
    ]
  }

  return (
    <Line
      // 換項目或換儀器的位置時重建圖表：plugins 只在建立時讀取一次
      key={`${analyte}|${changeDates.join(',')}`}
      aria-label={`${spec.label}趨勢圖，共 ${series.length} 次檢驗${instrumentStyles.hasMultiple ? '，不同儀器用不同形狀的點' : ''}，各次數值請見下方清單`}
      data={data}
      plugins={[instrumentChangePlugin(changeDates)]}
      options={baseOptions({
        // 不從 0 開始：鈉、氯這類數值落在 100 以上，從 0 畫會把變化壓平。上下各留一點空間
        y: {
          type: 'linear',
          position: 'left',
          grace: '10%',
          title: { display: true, text: spec.unit }
        }
      })}
    />
  )
}

// 收縮壓趨勢（血壓詳細頁）。背景是 IRIS 血壓子分期色帶（ADR-011 第 3c 步）：
// 色帶只標示區間，子分期依多次量測判斷。在醫院量畫實心點、在家量畫空心點，不只靠顏色區分。
// x 用測量時間（ISO），同一天量兩次也分得開
export function BloodPressureChart({
  readings
}: {
  readings: readonly Pick<BloodPressureReading, 'measuredAt' | 'systolicMmHg' | 'setting'>[]
}) {
  const points = [...readings].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
  const maxSystolic = Math.max(0, ...points.map((point) => point.systolicMmHg))
  const data: TimeLineData = {
    datasets: [
      {
        label: '收縮壓 (mmHg)',
        data: points.map((point) => ({ x: point.measuredAt, y: point.systolicMmHg })),
        yAxisID: 'y',
        borderColor: COLORS.bloodPressure,
        backgroundColor: COLORS.bloodPressure,
        pointBackgroundColor: points.map((point) =>
          point.setting === 'HOME' ? COLORS.hollowPoint : COLORS.bloodPressure
        ),
        pointBorderColor: COLORS.bloodPressure,
        pointBorderWidth: 2,
        // 實心／空心要看得出來，點數多時仍保留小圓點
        pointRadius: points.length > MAX_POINTS_WITH_MARKERS ? 2 : 4,
        tension: 0.2
      }
    ]
  }

  return (
    <Line
      aria-label={`收縮壓趨勢圖，共 ${points.length} 次量測，背景色帶為 IRIS 血壓子分期區間，各次數值請見下方清單`}
      data={data}
      plugins={[bloodPressureBandsPlugin]}
      options={baseOptions({
        y: {
          type: 'linear',
          position: 'left',
          // 至少顯示 100–200，四段色帶都看得到，單次量測時也看得出高低
          suggestedMin: 100,
          suggestedMax: Math.max(200, maxSystolic + 10),
          title: { display: true, text: 'mmHg' }
        }
      })}
    />
  )
}

// UPC 趨勢（尿檢詳細頁）。背景是 IRIS 蛋白尿子分期色帶；有發炎或出血跡象的那次畫成三角形，
// 提醒那個數值可能偏高（判讀前提是沒有泌尿道發炎或出血）
export function UpcChart({
  tests
}: {
  tests: readonly Pick<UrineTest, 'testDate' | 'upc' | 'inflammationSigns'>[]
}) {
  const points = tests
    .flatMap((test) => (test.upc === undefined ? [] : [{ ...test, upc: test.upc }]))
    .sort((a, b) => a.testDate.localeCompare(b.testDate))
  const maxUpc = Math.max(0, ...points.map((point) => point.upc))
  const data: TimeLineData = {
    datasets: [
      {
        label: 'UPC',
        data: points.map((point) => ({ x: point.testDate, y: point.upc })),
        yAxisID: 'y',
        borderColor: COLORS.upc,
        backgroundColor: COLORS.upc,
        pointStyle: points.map((point) =>
          point.inflammationSigns === 'PRESENT' ? 'triangle' : 'circle'
        ),
        pointRadius: points.map((point) => (point.inflammationSigns === 'PRESENT' ? 6 : 4)),
        tension: 0.2
      }
    ]
  }

  return (
    <Line
      aria-label={`UPC 趨勢圖，共 ${points.length} 次檢驗，背景色帶為 IRIS 蛋白尿子分期區間，各次數值請見下方清單`}
      data={data}
      plugins={[proteinuriaBandsPlugin]}
      options={baseOptions({
        y: {
          type: 'linear',
          position: 'left',
          // 至少顯示 0–0.6，三段色帶都看得到
          min: 0,
          suggestedMax: Math.max(0.6, Math.ceil((maxUpc + 0.1) * 10) / 10),
          title: { display: true, text: 'UPC' }
        }
      })}
    />
  )
}

function BandSwatch({ rgb }: { rgb: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-3 w-5 shrink-0 rounded-[2px]"
      style={{ backgroundColor: `rgba(${rgb}, ${LEGEND_SWATCH_ALPHA})` }}
    />
  )
}

function BandLegendList({
  bands
}: {
  bands: readonly { label: string; range: string; rgb: string }[]
}) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1">
      {bands.map((band) => (
        <li key={band.label} className="flex items-center gap-1.5">
          <BandSwatch rgb={band.rgb} />
          <span>{`${band.label} ${band.range}`}</span>
        </li>
      ))}
    </ul>
  )
}

function DotSwatch({ isHollow }: { isHollow: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
      <circle
        cx="6"
        cy="6"
        r="4"
        fill={isHollow ? COLORS.hollowPoint : COLORS.bloodPressure}
        stroke={COLORS.bloodPressure}
        strokeWidth="2"
      />
    </svg>
  )
}

export function BloodPressureLegend({ hasHome }: { hasHome: boolean }) {
  return (
    <div className="space-y-1.5 text-xs text-muted-foreground">
      <p>背景色帶：IRIS 血壓子分期區間（貓，收縮壓 mmHg）</p>
      <BandLegendList bands={BLOOD_PRESSURE_SUBSTAGE_BANDS} />
      {hasHome && (
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          <li className="flex items-center gap-1.5">
            <DotSwatch isHollow={false} />
            <span>在醫院量</span>
          </li>
          <li className="flex items-center gap-1.5">
            <DotSwatch isHollow />
            <span>在家量（不列入子分期參考）</span>
          </li>
        </ul>
      )}
    </div>
  )
}

export function UpcLegend({ hasInflammation }: { hasInflammation: boolean }) {
  return (
    <div className="space-y-1.5 text-xs text-muted-foreground">
      <p>背景色帶：IRIS 蛋白尿子分期區間（貓，UPC）</p>
      <BandLegendList bands={PROTEINURIA_SUBSTAGE_BANDS} />
      {hasInflammation && (
        <p className="flex items-center gap-1.5">
          <span className="text-[#2f6f8f]">
            <PointStyleSwatch style="triangle" />
          </span>
          <span>三角形：那次有發炎或出血跡象，UPC 可能偏高</span>
        </p>
      )}
    </div>
  )
}

// 圖例用的點形狀，畫成和圖上相同的形狀（Chart.js 的 pointStyle 名稱）
function PointStyleSwatch({ style }: { style: InstrumentPointStyle }) {
  const common = { fill: 'currentColor', stroke: 'currentColor', strokeWidth: 1.5 }
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
      {style === 'circle' && <circle cx="6" cy="6" r="4" {...common} />}
      {style === 'rect' && <rect x="2" y="2" width="8" height="8" {...common} />}
      {style === 'triangle' && <polygon points="6,1.5 10.5,10 1.5,10" {...common} />}
      {style === 'rectRot' && <polygon points="6,1 11,6 6,11 1,6" {...common} />}
      {style === 'star' && (
        <path d="M6 1v10M1 6h10M2.5 2.5l7 7M9.5 2.5l-7 7" {...common} fill="none" />
      )}
      {style === 'crossRot' && <path d="M2 2l8 8M10 2l-8 8" {...common} fill="none" />}
    </svg>
  )
}

// 圖下方的儀器圖例：圖上出現兩種以上的點時才顯示（ADR-011 決策 6）
export function InstrumentLegend({
  tests,
  analytes
}: {
  tests: BloodTest[]
  analytes: readonly BloodTestAnalyte[]
}) {
  const seriesList = analytes.map((analyte) => toAnalyteSeries(tests, analyte))
  const styles = buildInstrumentStyles(seriesList)
  if (!styles.hasMultiple) return null
  const hasChanges = findInstrumentChangeDates(seriesList).length > 0
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {styles.entries.map((entry) => (
          <li key={entry.instrument ?? 'unknown'} className="flex items-center gap-1.5">
            <PointStyleSwatch style={entry.style} />
            <span>{entry.instrument ?? '未記錄儀器'}</span>
          </li>
        ))}
      </ul>
      <p>
        不同儀器或方法的數值不一定能直接比較
        {hasChanges ? '；淡色直線標示換儀器的位置' : ''}。
      </p>
    </div>
  )
}
