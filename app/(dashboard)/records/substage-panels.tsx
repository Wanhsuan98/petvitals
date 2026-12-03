import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  UPC_MIN_SAMPLE_INTERVAL_DAYS,
  type BloodPressureSubstageSummary,
  type ProteinuriaSubstageSummary,
  type SubstageBand
} from '@/lib/iris-substage'

// 血壓與尿檢詳細頁的 IRIS 子分期參考（ADR-011 第 3c 步）。只說明「最近一次落在哪個區間」，
// 搭配量測次數、間隔與 IRIS 的多次量測建議，不把單次數值說成子分期結果

// 區間標籤：底色和圖上的色帶同色相，文字維持前景色確保對比
export function SubstagePill<T extends string>({ band }: { band: SubstageBand<T> }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold text-foreground"
      style={{ backgroundColor: `rgba(${band.rgb}, 0.3)` }}
    >
      {band.label}
    </span>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-label={title}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 rounded-lg bg-[#F7EED5] p-2 text-xs leading-relaxed text-[#6B4A12] dark:bg-[#A77A28]/20 dark:text-[#E0BD73]">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

export function BloodPressureSubstagePanel({ summary }: { summary: BloodPressureSubstageSummary }) {
  const { latest } = summary
  return (
    <Panel title="IRIS 血壓子分期參考">
      {latest ? (
        <>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span>
              最近一次醫院量測（{latest.date}）
              <strong className="tabular-nums"> {latest.systolicMmHg} mmHg</strong>，落在
            </span>
            <SubstagePill band={latest.band} />
            <span className="text-muted-foreground">
              區間（{latest.band.range} mmHg）{latest.isTreating ? '・治療中' : ''}
            </span>
          </p>
          <Note>
            醫院量共 {summary.clinicCount} 次
            {summary.lastIntervalDays !== null
              ? `，最近兩次相隔 ${summary.lastIntervalDays} 天`
              : ''}
            。
            {summary.hasMultipleDays
              ? '子分期需由獸醫師依多次量測判斷，這裡只標示最近一次落在哪個區間。'
              : 'IRIS 建議依多次量測判斷，最好是不同天的回診；目前的紀錄還不足以代表子分期。'}
          </Note>
        </>
      ) : (
        <Note>目前沒有在醫院量的血壓紀錄。</Note>
      )}
      {summary.homeCount > 0 && (
        <Note>
          在家量的 {summary.homeCount} 次血壓不列入子分期參考：IRIS 的分類以醫院的量測流程為前提。
        </Note>
      )}
    </Panel>
  )
}

export function ProteinuriaSubstagePanel({ summary }: { summary: ProteinuriaSubstageSummary }) {
  const { latest } = summary
  if (!latest) {
    return (
      <Panel title="IRIS 蛋白尿子分期參考">
        <Note>還沒有驗過 UPC 的尿檢紀錄。蛋白尿子分期依 UPC（尿蛋白／肌酸酐比）判斷。</Note>
      </Panel>
    )
  }
  return (
    <Panel title="IRIS 蛋白尿子分期參考">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span>
          最近一次 UPC（{latest.date}）<strong className="tabular-nums"> {latest.upc}</strong>
          ，落在
        </span>
        <SubstagePill band={latest.band} />
        <span className="text-muted-foreground">
          區間（{latest.band.range}）{latest.isTreating ? '・治療中' : ''}
        </span>
      </p>
      {latest.inflammationSigns === 'PRESENT' && (
        <Warning>這次尿檢有發炎或出血跡象，UPC 可能偏高，請和獸醫師確認。</Warning>
      )}
      <Note>
        共 {summary.count} 次 UPC
        {summary.lastIntervalDays !== null ? `，最近兩次相隔 ${summary.lastIntervalDays} 天` : ''}。
        {summary.meetsSampling
          ? '子分期需由獸醫師依多次檢驗判斷，這裡只標示最近一次落在哪個區間。'
          : `IRIS 建議依至少兩次、間隔至少 ${UPC_MIN_SAMPLE_INTERVAL_DAYS / 7} 週的尿液樣本判斷；目前的紀錄還不足以代表子分期。`}
        {latest.band.substage === 'BORDERLINE' && 'IRIS 建議持續落在臨界者 2 個月內重新評估。'}
      </Note>
      <Note>判讀前提是沒有泌尿道發炎或出血，並已排除其他造成蛋白尿的原因。</Note>
    </Panel>
  )
}
