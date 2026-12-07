import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getDailyCareStatus } from '@/lib/clinical'
import type { SavedCareSummary } from '@/lib/data/care-summaries'
import type { CatProfile, DailyCareLog, Prescription } from '@/lib/schemas'
import { formatDateWithWeekday } from '@/lib/utils'

// 首頁與打卡頁改版：localTime 為 null 相當於伺服器渲染，有值則是取得裝置時間後的畫面
const mocks = vi.hoisted(() => ({ localTime: null as number | null }))

vi.mock('@/lib/use-local-time', () => ({ useLocalTime: () => mocks.localTime }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/app/(dashboard)/care-summary-actions', () => ({ generateCareSummaryAction: vi.fn() }))
vi.mock('./log/actions', () => ({ createDailyCareLogAction: vi.fn() }))
vi.mock('./log/edit-actions', () => ({
  updateDailyCareLogAction: vi.fn(),
  deleteDailyCareLogAction: vi.fn()
}))

import { DashboardHomeClient } from './dashboard-home-client'
import { formatWeightChange, summarizeRecentWeight } from './home-summary'
import { LogForm } from './log/log-form'

const TODAY = '2026-12-03'
// 用本地時區建立，測試在任何時區執行都落在 12/03
const TODAY_LOCAL_TIME = new Date(2026, 11, 3, 21, 0).getTime()

const catProfile: CatProfile = {
  id: '00000000-0000-4000-8000-000000000002',
  ownerId: '00000000-0000-4000-8000-000000000001',
  name: '小橘',
  birthYear: 2019,
  targetWeightKg: 4.2,
  irisStage: 'STAGE_2',
  dailyFluidTargetMl: 200,
  subQFluidPrescribedMl: 50,
  subQFluidFrequencyPerDay: 3
}

let logIndex = 0
function makeLog(date: string, hour: number, overrides: Partial<DailyCareLog> = {}): DailyCareLog {
  logIndex += 1
  return {
    id: `00000000-0000-4000-8000-${String(logIndex).padStart(12, '0')}`,
    petId: catProfile.id,
    recordedAt: new Date(
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)) - 1,
      Number(date.slice(8, 10)),
      hour
    ).toISOString(),
    date,
    subQFluidMl: 50,
    waterIntakeMl: 60,
    appetiteLevel: 'NORMAL',
    vomitCount: 0,
    ...overrides
  }
}

beforeEach(() => {
  mocks.localTime = null
})

describe('getDailyCareStatus', () => {
  const cat = { subQFluidPrescribedMl: 50, subQFluidFrequencyPerDay: 3 }

  it('is not started without logs today', () => {
    expect(getDailyCareStatus(0, { fluidProgressPercent: 0, waterProgressPercent: 0 }, cat)).toBe(
      'NOT_STARTED'
    )
  })

  it('needs both fluid and water to be complete', () => {
    expect(
      getDailyCareStatus(2, { fluidProgressPercent: 100, waterProgressPercent: 90 }, cat)
    ).toBe('IN_PROGRESS')
    expect(
      getDailyCareStatus(3, { fluidProgressPercent: 100, waterProgressPercent: 100 }, cat)
    ).toBe('COMPLETE')
  })

  it('only checks water when no subcutaneous fluid is prescribed', () => {
    expect(
      getDailyCareStatus(
        1,
        { fluidProgressPercent: 0, waterProgressPercent: 100 },
        { subQFluidPrescribedMl: 0, subQFluidFrequencyPerDay: 1 }
      )
    ).toBe('COMPLETE')
  })
})

describe('formatDateWithWeekday', () => {
  it('formats the date with its weekday', () => {
    expect(formatDateWithWeekday('2026-12-03')).toBe('12 月 3 日 星期四')
  })
})

describe('summarizeRecentWeight', () => {
  it('compares the first and last weighed day within 7 days', () => {
    const logs = [
      makeLog('2026-11-20', 8, { weightKg: 3.6 }),
      makeLog('2026-11-28', 8, { weightKg: 3.47 }),
      makeLog('2026-12-03', 8, { weightKg: 3.5 }),
      makeLog('2026-12-03', 20, { weightKg: 3.42 })
    ]
    const summary = summarizeRecentWeight(logs, TODAY)
    expect(summary.latest).toEqual({ date: TODAY, weightKg: 3.42 })
    expect(summary.trend).toEqual([3.47, 3.42])
    expect(summary.changeKg).toBe(-0.05)
    expect(formatWeightChange(-0.05)).toBe('7 天內 −0.05 kg')
  })

  it('keeps an older latest weight without a 7-day change', () => {
    const summary = summarizeRecentWeight([makeLog('2026-11-20', 8, { weightKg: 3.6 })], TODAY)
    expect(summary.latest).toEqual({ date: '2026-11-20', weightKg: 3.6 })
    expect(summary.changeKg).toBeNull()
  })

  it('only reports the latest weight before the device date is known', () => {
    const summary = summarizeRecentWeight([makeLog(TODAY, 8, { weightKg: 3.5 })], '')
    expect(summary).toEqual({ latest: { date: TODAY, weightKg: 3.5 }, trend: [], changeKg: null })
  })
})

describe('home page', () => {
  function render(
    logs: DailyCareLog[],
    cat: CatProfile = catProfile,
    prescriptions: Prescription[] = [],
    careSummary: SavedCareSummary | null = null
  ) {
    return renderToStaticMarkup(
      createElement(DashboardHomeClient, {
        catProfile: cat,
        dailyCareLogs: logs,
        pendingInvitationCount: 0,
        prescriptions,
        careSummary,
        serverToday: TODAY
      })
    )
  }

  function makePrescription(id: number, overrides: Partial<Prescription> = {}): Prescription {
    return {
      id: `00000000-0000-4000-b000-${String(id).padStart(12, '0')}`,
      petId: catProfile.id ?? '00000000-0000-4000-8000-000000000002',
      name: `用藥${id}`,
      kind: 'MEDICATION',
      ...overrides
    }
  }

  it('shows medications in use between today care and weight, up to three', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const html = render([], catProfile, [
      makePrescription(1, { dosage: '1/4 顆，每天 2 次' }),
      makePrescription(2),
      makePrescription(3),
      makePrescription(4),
      makePrescription(5, { endDate: '2026-01-01' }),
      makePrescription(6, { startDate: '2027-01-01' })
    ])
    expect(html).toContain('目前用藥與飲食')
    expect(html).toContain('共 4 項')
    expect(html).toContain('1/4 顆，每天 2 次')
    expect(html).toContain('還有 1 項')
    expect(html).not.toContain('用藥4')
    // 已停用、尚未開始的不放首頁
    expect(html).not.toContain('用藥5')
    expect(html).not.toContain('用藥6')
    expect(html).toContain('href="/settings/prescriptions?from=home"')
    expect(html.indexOf('今日照護')).toBeLessThan(html.indexOf('目前用藥與飲食'))
    expect(html.indexOf('目前用藥與飲食')).toBeLessThan(html.indexOf('href="/records/weight'))
  })

  it('only links to the AI summary on the report, without showing AI content on home', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const before = render([])
    expect(before).toContain('AI 回診前整理')
    expect(before).toContain('回診前把近 6 個月的紀錄整理成重點')
    expect(before).toContain(`href="/report/${catProfile.id}#ai-summary"`)

    const html = render([], catProfile, [], {
      summary: {
        recentChanges: [{ metric: 'WEIGHT', text: '體重近期變化的內容' }],
        systemAlerts: [],
        questionsForVet: ['問題一？', '問題二？'],
        dataNote: null
      },
      periodStart: '2026-06-03',
      periodEnd: TODAY,
      generatedAt: `${TODAY}T08:00:00.000Z`
    })
    expect(html).toContain('2 個可以問獸醫的問題')
    expect(html).not.toContain('體重近期變化的內容')
    expect(html).not.toContain('問題一？')
    // 首頁不顯示 AI 內容，也就不需要比賽指定的提示文字
    expect(html).not.toContain('本作品提供之資訊僅供輔助參考')
    expect(html.indexOf('AI 回診前整理')).toBeLessThan(html.indexOf('href="/records/weight'))
  })

  it('hides the medication card when nothing is in use', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const html = render([], catProfile, [makePrescription(1, { endDate: '2026-01-01' })])
    expect(html).not.toContain('目前用藥與飲食')
  })

  it('puts today care with the check-in button first and links to the details', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const html = render([makeLog(TODAY, 8), makeLog(TODAY, 14)])
    expect(html.indexOf('今日照護')).toBeLessThan(html.indexOf('新增血檢'))
    expect(html).toContain('href="/log"')
    // 從首頁進去的頁面，返回時回到首頁（ADR-016）
    expect(html).toContain('href="/records/weight?from=home"')
    expect(html).toContain('href="/records/new?from=home"')
    expect(html).toContain('12 月 3 日 星期四')
    expect(html).toContain('進行中')
    expect(html).toContain('今天打卡 2 次・最後一次 14:00')
    expect(html).toContain('100 / 150 ml')
    expect(html).not.toContain('提醒排程')
  })

  it('shows completion when fluid and water both reach their targets', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const logs = [8, 12, 18].map((hour) => makeLog(TODAY, hour, { waterIntakeMl: 70 }))
    expect(render(logs)).toContain('✓ 今日完成')
  })

  it('does not show a status before the device date is known', () => {
    const html = render([makeLog(TODAY, 8)])
    expect(html).not.toContain('進行中')
    expect(html).not.toContain('尚未打卡')
  })

  it('hides the fluid progress when no fluid is prescribed', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const html = render([], { ...catProfile, subQFluidPrescribedMl: 0 })
    expect(html).not.toContain('皮下輸液')
    expect(html).toContain('今天還沒打卡')
  })
})

describe('check-in page', () => {
  function render(logs: DailyCareLog[]) {
    return renderToStaticMarkup(
      createElement(LogForm, {
        dailyCareLogs: logs,
        prescribedSubQFluidMl: 50,
        fluidTargetMl: 150,
        waterTargetMl: 200
      })
    )
  }

  it('shows today progress and links each log to its edit page, newest first', () => {
    mocks.localTime = TODAY_LOCAL_TIME
    const morning = makeLog(TODAY, 8, { weightKg: 3.42 })
    const afternoon = makeLog(TODAY, 14)
    const html = render([morning, afternoon, makeLog('2026-12-02', 8)])
    expect(html).toContain('今日已記錄 2 筆')
    expect(html.indexOf(`/log/${afternoon.id}/edit`)).toBeLessThan(
      html.indexOf(`/log/${morning.id}/edit`)
    )
    expect(html).toContain('輸液 50 ml・飲水 60 ml・體重 3.42 kg')
    expect(html).toContain('aria-valuenow="67"')
    // 刪除移到編輯頁，打卡頁的清單不再放刪除按鈕
    expect(html).not.toMatch(/<button[^>]*>[^<]*刪除/)
  })
})
