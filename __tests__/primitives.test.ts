import { describe, expect, it } from 'vitest'

import { normalizeUtterance, segmentUtterance } from '../src/normalize'
import { parseNumberWord, findNumbers } from '../src/numbers'
import { parseDateExpression, findDuration } from '../src/dates'

describe('normalizeUtterance / segmentUtterance', () => {
  it('lowercases, strips punctuation, unifies hyphens and apostrophes', () => {
    expect(normalizeUtterance("Let's do Push-Pull!")).toBe('lets do push pull')
  })

  it('segments on punctuation and spoken connectors, but never on bare "and"', () => {
    expect(
      segmentUtterance('create workout, 30 minutes; then add legs and then stretch.'),
    ).toEqual(['create workout', '30 minutes', 'add legs', 'stretch'])
    expect(segmentUtterance('an hour and a half of yoga')).toEqual([
      'an hour and a half of yoga',
    ])
  })

  it('segments on "before"', () => {
    expect(segmentUtterance('one day at niseko before going to sapporo')).toEqual([
      'one day at niseko',
      'going to sapporo',
    ])
  })
})

describe('numbers', () => {
  it('parses digits, ordinals, and number words', () => {
    expect(parseNumberWord('30')).toBe(30)
    expect(parseNumberWord('26th')).toBe(26)
    expect(parseNumberWord('two')).toBe(2)
    expect(parseNumberWord('ninety')).toBe(90)
    expect(parseNumberWord('chest')).toBeNull()
  })

  it('finds compound number words', () => {
    expect(findNumbers(['twenty', 'five', 'reps', 'and', '3', 'sets'])).toEqual([
      { index: 0, length: 2, value: 25 },
      { index: 4, length: 1, value: 3 },
    ])
  })
})

describe('dates', () => {
  const ctx = { today: '2026-07-06' }

  it('resolves relative day words', () => {
    expect(parseDateExpression(['today'], ctx)?.iso).toBe('2026-07-06')
    expect(parseDateExpression(['tomorrow'], ctx)?.iso).toBe('2026-07-07')
    expect(parseDateExpression(['day', 'after', 'tomorrow'], ctx)?.iso).toBe('2026-07-08')
  })

  it('resolves weekdays to the next occurrence (2026-07-06 is a Monday)', () => {
    expect(parseDateExpression(['friday'], ctx)?.iso).toBe('2026-07-10')
    expect(parseDateExpression(['next', 'monday'], ctx)?.iso).toBe('2026-07-13')
  })

  it('resolves "the 26th" to the next matching day-of-month, folding "on the" in', () => {
    const match = parseDateExpression(['on', 'the', '26th'], ctx)
    expect(match).toEqual({ index: 0, length: 3, iso: '2026-07-26' })
    // A day that already passed this month rolls to next month.
    expect(parseDateExpression(['the', '3rd'], ctx)?.iso).toBe('2026-08-03')
  })

  it('prefers the in-range occurrence when a context range is given', () => {
    const withRange = { today: '2026-07-06', range: { start: '2026-12-20', end: '2027-01-05' } }
    expect(parseDateExpression(['the', '3rd'], withRange)?.iso).toBe('2027-01-03')
  })

  it('resolves month + day, rolling into next year when past', () => {
    expect(parseDateExpression(['march', '26'], ctx)?.iso).toBe('2027-03-26')
    expect(parseDateExpression(['26', 'december'], ctx)?.iso).toBe('2026-12-26')
    expect(parseDateExpression(['december', '26th'], ctx)?.iso).toBe('2026-12-26')
  })

  it('resolves app-supplied aliases ("on arrival")', () => {
    const withAlias = { today: '2026-07-06', dateAliases: { arrival: '2026-07-26' } }
    expect(parseDateExpression(['on', 'arrival'], withAlias)).toEqual({
      index: 0,
      length: 2,
      iso: '2026-07-26',
    })
  })

  it('rejects impossible days instead of overflowing', () => {
    expect(parseDateExpression(['the', '31st'], { today: '2026-02-01' })?.iso).toBe(
      '2026-03-31',
    )
  })

  it('finds time durations, normalized to minutes', () => {
    expect(findDuration(['30', 'minutes'], 'time')).toEqual({
      index: 0,
      length: 2,
      value: 30,
      unit: 'minutes',
    })
    expect(findDuration(['two', 'hours'], 'time')?.value).toBe(120)
    expect(findDuration(['half', 'an', 'hour'], 'time')?.value).toBe(30)
    expect(findDuration(['an', 'hour', 'and', 'a', 'half'], 'time')?.value).toBe(90)
  })

  it('finds stay durations, keeping nights and days distinct', () => {
    expect(findDuration(['for', '4', 'nights'], 'stay')).toEqual({
      index: 1,
      length: 2,
      value: 4,
      unit: 'nights',
    })
    expect(findDuration(['one', 'day', 'of', 'snowboarding'], 'stay')?.unit).toBe('days')
  })
})
