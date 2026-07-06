// Roadmap item 6 — cross-command temporal inference, still fully
// deterministic. Speech like "one day of snowboarding before going to
// sapporo on the 23rd" carries two commands where only the second is dated;
// a person hears that the snowboarding is the day before. This pass fills a
// *missing* date on one command from an *adjacent* command's date using the
// spoken connector between them ("before"/"after"), and nothing else:
//
//   A [before] B(dated)  →  A.date = B.date − span(A)
//   A(dated) [after] B   →  B.date = A.date + span(A)
//
// where span is the command's own stay-duration in days (default 1). It is
// deliberately a separate, opt-in call, not folded into parseUtterance:
// "report don't guess" stays the default, an inferred date is always shown
// in the confirm step, and it only ever fills a gap — never overrides a date
// the speaker actually gave, and never invents one with no dated neighbour.

import { shiftIsoDate } from './dates'
import {
  commandSummary,
  computeMissingRequired,
  type CommandSpec,
  type ParsedCommand,
  type ParseResult,
  type SlotValue,
} from './parser'

function specByName(commands: readonly CommandSpec[]): Map<string, CommandSpec> {
  const map = new Map<string, CommandSpec>()
  for (const spec of commands) if (!map.has(spec.name)) map.set(spec.name, spec)
  return map
}

/** Name of the command's first `date` slot, or null if it has none. */
function dateSlotName(spec: CommandSpec | undefined): string | null {
  const slot = spec?.slots.find((s) => s.type === 'date')
  return slot ? slot.name : null
}

/** The command's stay span in days: its `duration` slot with `kind: 'stay'`
 * if present (a 2-night hotel spans 2), else 1. */
function spanDays(command: ParsedCommand): number {
  for (const value of Object.values(command.args)) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      'unit' in value &&
      (value.unit === 'nights' || value.unit === 'days')
    ) {
      return value.value
    }
  }
  return 1
}

function isoDateArg(command: ParsedCommand, slotName: string | null): string | null {
  if (!slotName) return null
  const value = command.args[slotName]
  return typeof value === 'string' ? value : null
}

function withDate(
  command: ParsedCommand,
  spec: CommandSpec,
  slotName: string,
  iso: string,
): ParsedCommand {
  const args: Record<string, SlotValue> = { ...command.args, [slotName]: iso }
  return {
    ...command,
    args,
    missingRequired: computeMissingRequired(spec, args),
    summary: commandSummary(spec, args),
  }
}

/**
 * Returns a new ParseResult with adjacent-command dates inferred where a
 * connector makes them unambiguous (see file header). Idempotent, and a
 * no-op when there are no connectors, no dated neighbours, or the target
 * command has no date slot. Requires the same `commands` registry passed to
 * `parseUtterance` (to locate each command's date/duration slots).
 */
export function inferSequentialDates(
  result: ParseResult,
  commands: readonly CommandSpec[],
): ParseResult {
  const specs = specByName(commands)
  const next = result.commands.slice()

  for (let i = 1; i < next.length; i++) {
    const link = result.links[i]
    if (link === null) continue

    const earlier = next[i - 1]!
    const later = next[i]!
    const earlierSpec = specs.get(earlier.name)
    const laterSpec = specs.get(later.name)
    if (!earlierSpec || !laterSpec) continue

    const earlierDateSlot = dateSlotName(earlierSpec)
    const laterDateSlot = dateSlotName(laterSpec)

    if (link === 'before') {
      // "earlier before later": push the earlier command back from later's date.
      const laterDate = isoDateArg(later, laterDateSlot)
      if (earlierDateSlot && !isoDateArg(earlier, earlierDateSlot) && laterDate) {
        next[i - 1] = withDate(
          earlier,
          earlierSpec,
          earlierDateSlot,
          shiftIsoDate(laterDate, -spanDays(earlier)),
        )
      }
    } else {
      // "earlier then later": push the later command forward from earlier's date.
      const earlierDate = isoDateArg(earlier, earlierDateSlot)
      if (laterDateSlot && !isoDateArg(later, laterDateSlot) && earlierDate) {
        next[i] = withDate(
          later,
          laterSpec,
          laterDateSlot,
          shiftIsoDate(earlierDate, spanDays(earlier)),
        )
      }
    }
  }

  return { ...result, commands: next }
}
