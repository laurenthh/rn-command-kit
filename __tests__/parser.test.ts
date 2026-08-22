// End-to-end acceptance tests over realistic app registries — including,
// verbatim, the two example utterances this package was commissioned from.

import { describe, expect, it } from 'vitest'

import { parseUtterance, type CommandSpec } from '../src/parser'

// ── A gym-copilot-shaped registry ──────────────────────────────────────────

const GYM_COMMANDS: CommandSpec[] = [
  {
    name: 'createWorkout',
    phrases: ['create workout', 'create a workout', 'new workout', 'start a workout'],
    slots: [
      { name: 'duration', type: 'duration', kind: 'time' },
      {
        name: 'focus',
        type: 'enum',
        values: {
          'upper-body': ['upper body', 'upper'],
          'lower-body': ['lower body', 'lower', 'legs day'],
          'full-body': ['full body'],
        },
      },
    ],
  },
  {
    name: 'addExercises',
    phrases: ['add'],
    slots: [
      {
        name: 'groups',
        type: 'countedEnum',
        values: {
          chest: ['chest'],
          'push-pull': ['push pull'],
          legs: ['leg', 'legs'],
          core: ['core', 'abs'],
        },
        required: true,
      },
      { name: 'warmups', type: 'flag', phrases: ['include warmups', 'with warmups', 'warmups', 'warm ups'] },
    ],
  },
]

describe('gym registry', () => {
  it('parses the commissioning example: workout + exercises + warmups', () => {
    const result = parseUtterance(
      'create workout, 30 minutes, upper body; add two chest exercises, 2 push-pull exercises, include warmups',
      GYM_COMMANDS,
      { today: '2026-07-06' },
    )

    expect(result.unmatched).toEqual([])
    expect(result.commands).toHaveLength(2)

    expect(result.commands[0]).toMatchObject({
      name: 'createWorkout',
      args: { duration: { value: 30, unit: 'minutes' }, focus: 'upper-body' },
      missingRequired: [],
    })
    expect(result.commands[1]).toMatchObject({
      name: 'addExercises',
      args: {
        groups: [
          { value: 'chest', count: 2 },
          { value: 'push-pull', count: 2 },
        ],
        warmups: true,
      },
      missingRequired: [],
    })
  })

  it('handles spoken fillers and number words', () => {
    const result = parseUtterance(
      'please create a workout for half an hour, full body',
      GYM_COMMANDS,
      { today: '2026-07-06' },
    )
    expect(result.commands[0]!.args).toEqual({
      duration: { value: 30, unit: 'minutes' },
      focus: 'full-body',
    })
  })

  it('reports missing required slots instead of guessing', () => {
    const result = parseUtterance('add some stuff', GYM_COMMANDS, { today: '2026-07-06' })
    expect(result.commands[0]!.missingRequired).toEqual(['groups'])
  })

  it('collects segments that match nothing as unmatched', () => {
    const result = parseUtterance('banana banana banana', GYM_COMMANDS, {
      today: '2026-07-06',
    })
    expect(result.commands).toEqual([])
    expect(result.unmatched).toEqual(['banana banana banana'])
  })
})

// ── A travel-copilot-shaped registry ───────────────────────────────────────

const TRAVEL_COMMANDS: CommandSpec[] = [
  {
    name: 'addSubtrip',
    phrases: ['going to', 'heading to', 'travel to'],
    slots: [
      { name: 'destination', type: 'text', after: ['to'], atStart: true, required: true },
      { name: 'startDate', type: 'date' },
    ],
  },
  {
    name: 'addHotel',
    phrases: ['staying', 'stay'],
    slots: [
      { name: 'hotelName', type: 'text', after: ['at'], required: true },
      { name: 'nights', type: 'duration', kind: 'stay' },
    ],
  },
  {
    name: 'addActivity',
    phrases: ['planning to go to', 'planning to visit', 'planning to', 'visit', 'doing'],
    slots: [
      { name: 'activityName', type: 'text', after: ['of'], atStart: true, required: true },
      { name: 'location', type: 'text', after: ['at'] },
      { name: 'date', type: 'date' },
      { name: 'days', type: 'duration', kind: 'stay' },
    ],
  },
]

describe('travel registry', () => {
  it('parses the Osaka commissioning example: subtrip + activity + hotel', () => {
    const result = parseUtterance(
      'going to osaka on the 26th, planning to go to the castle on arrival, staying for 4 nights at the asakusa grand hotel',
      TRAVEL_COMMANDS,
      { today: '2026-07-06', dateAliases: { arrival: '2026-07-26' } },
    )

    expect(result.unmatched).toEqual([])
    expect(result.commands).toHaveLength(3)

    expect(result.commands[0]).toMatchObject({
      name: 'addSubtrip',
      args: { destination: 'osaka', startDate: '2026-07-26' },
    })
    expect(result.commands[1]).toMatchObject({
      name: 'addActivity',
      args: { activityName: 'castle', date: '2026-07-26' },
    })
    expect(result.commands[2]).toMatchObject({
      name: 'addHotel',
      args: { hotelName: 'asakusa grand hotel', nights: { value: 4, unit: 'nights' } },
    })
  })

  it('parses the Niseko commissioning example: activity before subtrip', () => {
    const result = parseUtterance(
      'doing one day of snowboarding at niseko before going to sapporo on the 23rd',
      TRAVEL_COMMANDS,
      { today: '2026-07-06' },
    )

    expect(result.unmatched).toEqual([])
    expect(result.commands).toHaveLength(2)

    expect(result.commands[0]).toMatchObject({
      name: 'addActivity',
      args: {
        activityName: 'snowboarding',
        location: 'niseko',
        days: { value: 1, unit: 'days' },
      },
    })
    expect(result.commands[1]).toMatchObject({
      name: 'addSubtrip',
      args: { destination: 'sapporo', startDate: '2026-07-23' },
    })
  })

  it('uses a trip range to resolve bare day-of-month across a month boundary', () => {
    const result = parseUtterance('going to hakodate on the 2nd', TRAVEL_COMMANDS, {
      today: '2026-07-06',
      range: { start: '2026-07-26', end: '2026-08-09' },
    })
    expect(result.commands[0]!.args.startDate).toBe('2026-08-02')
  })

  it('longest phrase wins: "planning to go to X" is an activity, not a subtrip', () => {
    const result = parseUtterance('planning to go to the fish market', TRAVEL_COMMANDS, {
      today: '2026-07-06',
    })
    expect(result.commands[0]!.name).toBe('addActivity')
    expect(result.commands[0]!.args.activityName).toBe('fish market')
  })
})

// ── #141 grammar round (travel-copilot real-device fixtures, 2026-08-22) ──

const CONTINUABLE_TRAVEL: CommandSpec[] = TRAVEL_COMMANDS.map((spec) =>
  spec.name === 'addSubtrip'
    ? {
        ...spec,
        continuable: true,
        slots: [...spec.slots, { name: 'duration', type: 'duration', kind: 'stay' } as const],
      }
    : spec,
)

describe('continuable commands (#141)', () => {
  it('a connector reopens a continuable command without a trigger phrase', () => {
    const result = parseUtterance(
      'going to rusutsu for four days and then tomamu for three days',
      CONTINUABLE_TRAVEL,
      { today: '2026-08-22' },
    )
    expect(result.commands.map((c) => c.name)).toEqual(['addSubtrip', 'addSubtrip'])
    expect(result.commands[0]!.args.destination).toBe('rusutsu')
    expect(result.commands[0]!.args.duration).toEqual({ value: 4, unit: 'days' })
    expect(result.commands[1]!.args.destination).toBe('tomamu')
    expect(result.commands[1]!.args.duration).toEqual({ value: 3, unit: 'days' })
    expect(result.links).toEqual([null, 'after'])
  })

  it('comma segments still feed the current command, not a new one', () => {
    const result = parseUtterance(
      'going to rusutsu, on the 7th',
      CONTINUABLE_TRAVEL,
      { today: '2026-08-22' },
    )
    expect(result.commands).toHaveLength(1)
    expect(result.commands[0]!.args.startDate).toBe('2026-09-07')
  })

  it('non-continuable specs keep the old fragment-append behavior', () => {
    const result = parseUtterance(
      'going to rusutsu and then tomamu',
      TRAVEL_COMMANDS,
      { today: '2026-08-22' },
    )
    expect(result.commands).toHaveLength(1)
  })
})

describe('bare day-of-month after "the" (#141)', () => {
  it('"on the 6" parses as a date', () => {
    const result = parseUtterance('going to the restaurant on the 6', TRAVEL_COMMANDS, {
      today: '2026-08-22',
    })
    expect(result.commands[0]!.args.startDate).toBe('2026-09-06')
  })

  it('a naked digit with no article is not a date', () => {
    const result = parseUtterance('going to osaka 6', TRAVEL_COMMANDS, {
      today: '2026-08-22',
    })
    expect(result.commands[0]!.args.startDate).toBeUndefined()
  })
})
