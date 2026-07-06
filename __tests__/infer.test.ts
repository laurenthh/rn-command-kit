// Roadmap item 6: cross-command temporal inference. Kept a separate,
// opt-in pass — parse alone still reports the gap; inference fills it.

import { describe, expect, it } from 'vitest'

import { parseUtterance, type CommandSpec } from '../src/parser'
import { segmentUtteranceWithConnectors } from '../src/normalize'
import { inferSequentialDates } from '../src/infer'

const TRAVEL_COMMANDS: CommandSpec[] = [
  {
    name: 'addSubtrip',
    phrases: ['going to', 'heading to'],
    slots: [
      { name: 'destination', type: 'text', after: ['to'], atStart: true, required: true },
      { name: 'startDate', type: 'date' },
    ],
  },
  {
    name: 'addActivity',
    phrases: ['doing', 'visit'],
    slots: [
      { name: 'activityName', type: 'text', after: ['of'], atStart: true, required: true },
      { name: 'location', type: 'text', after: ['at'] },
      { name: 'date', type: 'date' },
      { name: 'days', type: 'duration', kind: 'stay' },
    ],
  },
]

const CTX = { today: '2026-07-06' }

describe('segmentUtteranceWithConnectors', () => {
  it('tags each segment with the connector that preceded it', () => {
    expect(
      segmentUtteranceWithConnectors('one day at niseko before going to sapporo'),
    ).toEqual([
      { text: 'one day at niseko', connector: null },
      { text: 'going to sapporo', connector: 'before' },
    ])
    expect(segmentUtteranceWithConnectors('go to kyoto then go to nara')).toEqual([
      { text: 'go to kyoto', connector: null },
      { text: 'go to nara', connector: 'after' },
    ])
  })

  it('carries a connector across a dropped empty segment (double delimiter)', () => {
    expect(segmentUtteranceWithConnectors('go to kyoto before. go to nara')).toEqual([
      { text: 'go to kyoto', connector: null },
      { text: 'go to nara', connector: 'before' },
    ])
  })

  it('still never splits on bare "and"', () => {
    expect(segmentUtteranceWithConnectors('an hour and a half of yoga')).toEqual([
      { text: 'an hour and a half of yoga', connector: null },
    ])
  })
})

describe('inferSequentialDates', () => {
  it('"before": the Niseko case — snowboarding takes the day before Sapporo', () => {
    const parsed = parseUtterance(
      'doing one day of snowboarding at niseko before going to sapporo on the 23rd',
      TRAVEL_COMMANDS,
      CTX,
    )
    // Parse alone does not guess the activity's date.
    expect(parsed.commands[0]!.args.date).toBeUndefined()
    expect(parsed.links).toEqual([null, 'before'])

    const inferred = inferSequentialDates(parsed, TRAVEL_COMMANDS)
    expect(inferred.commands[0]!.args.date).toBe('2026-07-22')
    // The dated command is untouched.
    expect(inferred.commands[1]!.args.startDate).toBe('2026-07-23')
  })

  it('"before" subtracts the full stay span, not just one day', () => {
    const parsed = parseUtterance(
      'doing two days of skiing before going to sapporo on the 23rd',
      TRAVEL_COMMANDS,
      CTX,
    )
    const inferred = inferSequentialDates(parsed, TRAVEL_COMMANDS)
    expect(inferred.commands[0]!.args.date).toBe('2026-07-21')
  })

  it('"after"/"then": the later command takes the day after the earlier one', () => {
    const parsed = parseUtterance(
      'going to kyoto on the 5th then going to nara',
      TRAVEL_COMMANDS,
      CTX,
    )
    const inferred = inferSequentialDates(parsed, TRAVEL_COMMANDS)
    expect(inferred.commands[1]!.args.startDate).toBe('2026-08-06')
  })

  it('never overrides a date the speaker actually gave', () => {
    const parsed = parseUtterance(
      'doing snowboarding on the 20th before going to sapporo on the 23rd',
      TRAVEL_COMMANDS,
      CTX,
    )
    const inferred = inferSequentialDates(parsed, TRAVEL_COMMANDS)
    expect(inferred.commands[0]!.args.date).toBe('2026-07-20')
  })

  it('is a no-op when the neighbour has no date to borrow from', () => {
    const parsed = parseUtterance(
      'doing snowboarding before going to sapporo',
      TRAVEL_COMMANDS,
      CTX,
    )
    const inferred = inferSequentialDates(parsed, TRAVEL_COMMANDS)
    expect(inferred.commands[0]!.args.date).toBeUndefined()
  })

  it('clears missingRequired when inference fills a required date', () => {
    const commands: CommandSpec[] = [
      { name: 'a', phrases: ['do a'], slots: [{ name: 'when', type: 'date', required: true }] },
      { name: 'b', phrases: ['do b'], slots: [{ name: 'when', type: 'date' }] },
    ]
    const parsed = parseUtterance('do a before do b on the 10th', commands, CTX)
    expect(parsed.commands[0]!.missingRequired).toEqual(['when'])
    const inferred = inferSequentialDates(parsed, commands)
    expect(inferred.commands[0]!.args.when).toBe('2026-07-09')
    expect(inferred.commands[0]!.missingRequired).toEqual([])
  })
})
