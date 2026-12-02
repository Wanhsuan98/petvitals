import { describe, expect, it } from 'vitest'

import type { AnalytePoint } from '@/lib/blood-test-results'

import {
  buildInstrumentStyles,
  describePointDetails,
  findInstrumentChangeDates
} from './instrument-styles'

function point(x: string, instrument?: string): AnalytePoint {
  return { x, y: 2, ...(instrument && { instrument }) }
}

describe('buildInstrumentStyles', () => {
  it('keeps plain circles and no legend when no instrument was recorded', () => {
    const styles = buildInstrumentStyles([[point('2026-08-01'), point('2026-09-01')]])
    expect(styles.styleFor(undefined)).toBe('circle')
    expect(styles.hasMultiple).toBe(false)
  })

  it('gives each instrument its own shape in order of first use, shared across lines', () => {
    const styles = buildInstrumentStyles([
      [point('2026-08-01'), point('2026-10-01', 'ProCyte Dx')],
      [point('2026-09-01', 'Catalyst One')]
    ])
    expect(styles.styleFor('Catalyst One')).toBe('rect')
    expect(styles.styleFor('ProCyte Dx')).toBe('triangle')
    expect(styles.entries).toEqual([
      { instrument: 'Catalyst One', style: 'rect' },
      { instrument: 'ProCyte Dx', style: 'triangle' },
      { instrument: undefined, style: 'circle' }
    ])
    expect(styles.hasMultiple).toBe(true)
  })

  it('treats instrument names differing only in case or spacing as the same instrument', () => {
    const series = [point('2026-08-01', 'Catalyst One'), point('2026-09-01', 'catalyst  one')]
    const styles = buildInstrumentStyles([series])
    expect(styles.styleFor('catalyst  one')).toBe('rect')
    expect(styles.entries).toEqual([{ instrument: 'Catalyst One', style: 'rect' }])
    expect(findInstrumentChangeDates([series])).toEqual([])
  })

  it('does not need a legend when every point used the same instrument', () => {
    const styles = buildInstrumentStyles([[point('2026-08-01', 'A'), point('2026-09-01', 'A')]])
    expect(styles.hasMultiple).toBe(false)
  })
})

describe('findInstrumentChangeDates', () => {
  it('marks where a line switches between recorded instruments, skipping unrecorded points', () => {
    expect(
      findInstrumentChangeDates([
        [
          point('2026-07-01'),
          point('2026-08-01', 'A'),
          point('2026-09-01'),
          point('2026-10-01', 'B'),
          point('2026-11-01', 'B')
        ]
      ])
    ).toEqual(['2026-10-01'])
  })
})

describe('describePointDetails', () => {
  it('labels the lab reference range with its instrument, or the hospital when unknown', () => {
    expect(
      describePointDetails({
        x: '2026-10-01',
        y: 4.6,
        instrument: 'Catalyst One',
        referenceRangeText: '3.1-7.5',
        rawUnit: 'mg/dL'
      })
    ).toEqual(['儀器：Catalyst One', '檢驗室參考區間（Catalyst One）：3.1-7.5 mg/dL'])
    expect(
      describePointDetails({
        x: '2026-10-01',
        y: 4.6,
        referenceRangeText: '3.1-7.5',
        hospitalName: '安家'
      })
    ).toEqual(['檢驗室參考區間（安家）：3.1-7.5'])
    expect(describePointDetails({ x: '2026-10-01', y: 4.6 })).toEqual([])
  })
})
