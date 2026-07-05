import { describe, expect, it } from 'vitest'

import { parseUtterance, type CommandSpec } from '../src/parser'
import { describePlan, executePlan } from '../src/plan'

const COMMANDS: CommandSpec[] = [
  {
    name: 'createWorkout',
    phrases: ['create workout'],
    slots: [{ name: 'duration', type: 'duration', kind: 'time' }],
    describe: (args) => {
      const duration = args.duration as { value: number } | undefined
      return duration ? `Create a ${duration.value}-minute workout` : 'Create a workout'
    },
  },
  {
    name: 'addExercises',
    phrases: ['add'],
    slots: [
      {
        name: 'groups',
        type: 'countedEnum',
        values: { chest: ['chest'] },
        required: true,
      },
    ],
  },
]

const CTX = { today: '2026-07-06' }

describe('describePlan', () => {
  it('uses app describe() when present, flags missing slots and unmatched speech', () => {
    const result = parseUtterance(
      'create workout 30 minutes; add some stuff; abracadabra',
      COMMANDS,
      CTX,
    )
    // "abracadabra" follows an open command, so it becomes an (ignored)
    // fragment rather than unmatched — test the truly-unmatched case separately.
    const lines = describePlan(result)
    expect(lines[0]).toBe('Create a 30-minute workout')
    expect(lines[1]).toContain('missing: groups')

    const nothing = describePlan(parseUtterance('abracadabra', COMMANDS, CTX))
    expect(nothing).toEqual(['(not understood: "abracadabra")'])
  })
})

describe('executePlan', () => {
  it('runs in order, feeding previous results forward', async () => {
    const calls: string[] = []
    const result = parseUtterance('create workout 30 minutes; add 2 chest', COMMANDS, CTX)

    const report = await executePlan(result, {
      createWorkout: async () => {
        calls.push('create')
        return { workoutId: 42 }
      },
      addExercises: async (_args, previous) => {
        calls.push('add')
        expect(previous).toEqual([{ workoutId: 42 }])
        return 'added'
      },
    })

    expect(calls).toEqual(['create', 'add'])
    expect(report.ok).toBe(true)
    expect(report.outcomes.map((outcome) => outcome.status)).toEqual(['ok', 'ok'])
  })

  it('skips incomplete commands and never guesses', async () => {
    const result = parseUtterance('add some stuff', COMMANDS, CTX)
    const report = await executePlan(result, {
      addExercises: async () => {
        throw new Error('should not run')
      },
    })
    expect(report.outcomes[0]!.status).toBe('skipped-missing-slots')
    expect(report.ok).toBe(false)
  })

  it('stops on the first error; later commands report not-run', async () => {
    const result = parseUtterance('create workout 30 minutes; add 2 chest', COMMANDS, CTX)
    const report = await executePlan(result, {
      createWorkout: async () => {
        throw new Error('db locked')
      },
      addExercises: async () => 'should not happen',
    })
    expect(report.outcomes.map((outcome) => outcome.status)).toEqual(['error', 'not-run'])
    expect(report.outcomes[0]!.error).toBe('db locked')
    expect(report.ok).toBe(false)
  })

  it('reports commands with no registered executor', async () => {
    const result = parseUtterance('create workout 30 minutes', COMMANDS, CTX)
    const report = await executePlan(result, {})
    expect(report.outcomes[0]!.status).toBe('skipped-no-executor')
  })
})
