// The core: utterance → ordered list of app commands with typed arguments.
//
// Deliberately deterministic — a grammar over app-declared command specs,
// not an LLM. The app defines *what can be said* (phrases + slots); this
// module only decides *which* command each segment starts and *which* slot
// each remaining token feeds. Consequences the consuming apps rely on:
//   - same input → same output, testable to the token,
//   - fully offline/on-device, no key, no latency, no rate limit,
//   - anything not understood lands in `unmatched`/`missingRequired`
//     instead of being guessed at — the confirm step (plan.ts) surfaces it.

import { segmentUtteranceWithConnectors, type ConnectorClass } from './normalize'
import { findNumbers, type NumberMatch } from './numbers'
import {
  findDuration,
  parseDateExpression,
  type DurationUnit,
  type ParseDateContext,
} from './dates'

export type SlotSpec =
  | { name: string; type: 'duration'; kind: 'time' | 'stay'; required?: boolean }
  | { name: string; type: 'date'; required?: boolean }
  | { name: string; type: 'number'; required?: boolean }
  | {
      /** Canonical value → spoken synonyms (multi-word allowed, normalized form). */
      name: string
      type: 'enum'
      values: Record<string, string[]>
      required?: boolean
    }
  | {
      /** Repeating "<count> <category>" pairs: "two chest, 2 push pull" →
       * [{value:'chest',count:2},{value:'push-pull',count:2}]. */
      name: string
      type: 'countedEnum'
      values: Record<string, string[]>
      /** Also match a bare synonym with no count as count 1. */
      allowBare?: boolean
      required?: boolean
    }
  | { name: string; type: 'flag'; phrases: string[] }
  | {
      /** Free-text capture (names of hotels, places, …): the tokens after
       * one of the `after` prepositions, up to the next already-consumed
       * token or stopword. `atStart` falls back to capturing from the start
       * of a fragment when no preposition is present (for commands whose
       * trigger phrase already swallowed it, e.g. "planning to go to X"). */
      name: string
      type: 'text'
      after: string[]
      atStart?: boolean
      required?: boolean
    }

export type CommandSpec = {
  name: string
  /** Spoken trigger phrases, normalized form, matched at segment start.
   * Longest match across all commands wins. */
  phrases: string[]
  slots: SlotSpec[]
  /** Optional human summary for the confirm step. */
  describe?: (args: Record<string, SlotValue>) => string
  /**
   * A spoken connector ("and then", "then", "after that", …) may open
   * another instance of this command without repeating a trigger phrase:
   * "going to rusutsu for four days and then tomamu for three days" is two
   * sub-trips, but only the first says "going to". Only a segment that (a)
   * follows a connector and (b) matches no command phrase continues this
   * way — plain comma/period segments keep feeding the current command's
   * slots, exactly as before. Opt-in per command because it is a grammar
   * decision the app owns.
   */
  continuable?: boolean
}

export type SlotValue =
  | string
  | number
  | boolean
  | { value: number; unit: DurationUnit }
  | Array<{ value: string; count: number }>

export type ParsedCommand = {
  name: string
  args: Record<string, SlotValue>
  /** Required slots the utterance didn't fill — the confirm UI should block or ask. */
  missingRequired: string[]
  /** Human-readable one-liner for the confirm step. */
  summary: string
}

export type ParseContext = ParseDateContext

export type ParseResult = {
  commands: ParsedCommand[]
  /** Segments that neither started a command nor followed one. Never guessed at. */
  unmatched: string[]
  /**
   * Per-command spoken connector, aligned to `commands`: the connector that
   * opened each command, describing its temporal link to the previous one
   * (`links[0]` is always `null`). Consumed by `inferSequentialDates`.
   */
  links: ConnectorClass[]
}

// Leading filler words a speaker naturally prefixes commands with.
const FILLERS = [
  'please',
  'ok',
  'okay',
  'hey',
  'so',
  'now',
  'i',
  'im',
  'am',
  'id',
  'like',
  'want',
  'wanna',
  'we',
  'were',
  'are',
  'lets',
  'can',
  'you',
  'to',
]

// Default stopwords that end a free-text capture: the prepositions that
// almost always introduce a *different* slot's content.
const TEXT_STOPWORDS = new Set([
  'on', 'at', 'for', 'from', 'until', 'till', 'by', 'with', 'in', 'to', 'of',
])

const ARTICLES = new Set(['the', 'a', 'an'])

function stripLeadingFillers(tokens: string[]): string[] {
  let start = 0
  while (start < tokens.length && FILLERS.includes(tokens[start]!)) start += 1
  // Never strip the whole segment — a segment that is ALL fillers stays intact.
  return start < tokens.length ? tokens.slice(start) : tokens
}

/** Longest phrase (in tokens) of any command matching at the token start. */
function matchCommandPhrase(
  tokens: readonly string[],
  commands: readonly CommandSpec[],
): { spec: CommandSpec; phraseLength: number } | null {
  let best: { spec: CommandSpec; phraseLength: number } | null = null
  for (const spec of commands) {
    for (const phrase of spec.phrases) {
      const phraseTokens = phrase.split(' ')
      if (phraseTokens.length > tokens.length) continue
      const matches = phraseTokens.every((word, i) => tokens[i] === word)
      if (matches && (!best || phraseTokens.length > best.phraseLength)) {
        best = { spec, phraseLength: phraseTokens.length }
      }
    }
  }
  return best
}

// A fragment is one delimiter-separated chunk of the utterance assigned to a
// command; consumption tracking stops two slots from claiming the same tokens.
type Fragment = { tokens: string[]; consumed: boolean[] }

function findSynonym(
  fragment: Fragment,
  synonyms: Record<string, string[]>,
  fromIndex = 0,
): { canonical: string; index: number; length: number } | null {
  for (let i = fromIndex; i < fragment.tokens.length; i++) {
    if (fragment.consumed[i]) continue
    for (const [canonical, spoken] of Object.entries(synonyms)) {
      for (const phrase of spoken) {
        const words = phrase.split(' ')
        if (i + words.length > fragment.tokens.length) continue
        const ok = words.every(
          (word, j) => fragment.tokens[i + j] === word && !fragment.consumed[i + j],
        )
        if (ok) return { canonical, index: i, length: words.length }
      }
    }
  }
  return null
}

function consume(fragment: Fragment, index: number, length: number): void {
  for (let i = index; i < index + length; i++) fragment.consumed[i] = true
}

function unconsumedView(fragment: Fragment): { tokens: string[]; map: number[] } {
  const tokens: string[] = []
  const map: number[] = []
  fragment.tokens.forEach((token, i) => {
    if (!fragment.consumed[i]) {
      tokens.push(token)
      map.push(i)
    }
  })
  return { tokens, map }
}

function extractSlot(
  slot: SlotSpec,
  fragments: Fragment[],
  ctx: ParseContext,
): SlotValue | undefined {
  switch (slot.type) {
    case 'flag': {
      for (const fragment of fragments) {
        const found = findSynonym(fragment, { flag: slot.phrases })
        if (found) {
          consume(fragment, found.index, found.length)
          return true
        }
      }
      return undefined
    }
    case 'duration': {
      for (const fragment of fragments) {
        const view = unconsumedView(fragment)
        const match = findDuration(view.tokens, slot.kind)
        if (match) {
          for (let i = match.index; i < match.index + match.length; i++) {
            fragment.consumed[view.map[i]!] = true
          }
          return { value: match.value, unit: match.unit }
        }
      }
      return undefined
    }
    case 'date': {
      for (const fragment of fragments) {
        const view = unconsumedView(fragment)
        const match = parseDateExpression(view.tokens, ctx)
        if (match) {
          for (let i = match.index; i < match.index + match.length; i++) {
            fragment.consumed[view.map[i]!] = true
          }
          return match.iso
        }
      }
      return undefined
    }
    case 'countedEnum': {
      const results: Array<{ value: string; count: number }> = []
      for (const fragment of fragments) {
        // Pass 1: "<number> … <synonym>" with the synonym within 3 tokens.
        const view = unconsumedView(fragment)
        const numbers = findNumbers(view.tokens)
        for (const num of numbers) {
          const synonym = findSynonymNear(fragment, view, num, slot.values)
          if (synonym) {
            for (let i = num.index; i < num.index + num.length; i++) {
              fragment.consumed[view.map[i]!] = true
            }
            consume(fragment, synonym.index, synonym.length)
            results.push({ value: synonym.canonical, count: num.value })
          }
        }
      }
      if (slot.allowBare) {
        for (const fragment of fragments) {
          let found = findSynonym(fragment, slot.values)
          while (found) {
            consume(fragment, found.index, found.length)
            results.push({ value: found.canonical, count: 1 })
            found = findSynonym(fragment, slot.values)
          }
        }
      }
      return results.length > 0 ? results : undefined
    }
    case 'enum': {
      for (const fragment of fragments) {
        const found = findSynonym(fragment, slot.values)
        if (found) {
          consume(fragment, found.index, found.length)
          return found.canonical
        }
      }
      return undefined
    }
    case 'number': {
      for (const fragment of fragments) {
        const view = unconsumedView(fragment)
        const match = findNumbers(view.tokens)[0]
        if (match) {
          for (let i = match.index; i < match.index + match.length; i++) {
            fragment.consumed[view.map[i]!] = true
          }
          return match.value
        }
      }
      return undefined
    }
    case 'text': {
      for (const fragment of fragments) {
        const captured = captureText(fragment, slot.after, slot.atStart ?? false)
        if (captured) return captured
      }
      return undefined
    }
  }
}

/** Synonym search constrained to start within 3 tokens after a number match
 * (in unconsumed-view coordinates), so "two chest exercises" binds 2→chest
 * without letting a count claim a category from the far end of the segment. */
function findSynonymNear(
  fragment: Fragment,
  view: { tokens: string[]; map: number[] },
  num: NumberMatch,
  values: Record<string, string[]>,
): { canonical: string; index: number; length: number } | null {
  const windowStart = num.index + num.length
  for (let offset = 0; offset < 3; offset++) {
    const viewIndex = windowStart + offset
    if (viewIndex >= view.tokens.length) break
    const realIndex = view.map[viewIndex]!
    const found = findSynonym(fragment, values, realIndex)
    if (found && found.index === realIndex) return found
  }
  return null
}

function captureText(fragment: Fragment, after: string[], atStart: boolean): string | null {
  let start = -1
  for (let i = 0; i < fragment.tokens.length; i++) {
    if (!fragment.consumed[i] && after.includes(fragment.tokens[i]!)) {
      fragment.consumed[i] = true
      start = i + 1
      break
    }
  }
  if (start === -1) {
    if (!atStart) return null
    start = 0
  }

  const words: string[] = []
  for (let i = start; i < fragment.tokens.length; i++) {
    const token = fragment.tokens[i]!
    if (fragment.consumed[i] || TEXT_STOPWORDS.has(token)) break
    if (words.length === 0 && ARTICLES.has(token)) {
      fragment.consumed[i] = true
      continue
    }
    fragment.consumed[i] = true
    words.push(token)
  }
  return words.length > 0 ? words.join(' ') : null
}

function defaultSummary(name: string, args: Record<string, SlotValue>): string {
  const parts = Object.entries(args).map(([key, value]) => {
    if (Array.isArray(value)) {
      return `${key}: ${value.map((v) => `${v.count}× ${v.value}`).join(' + ')}`
    }
    if (typeof value === 'object') return `${key}: ${value.value} ${value.unit}`
    return `${key}: ${value}`
  })
  return parts.length > 0 ? `${name} — ${parts.join(', ')}` : name
}

/** A command's confirm-step summary (app `describe` if provided, else a
 * default rendering of its args). Exported so post-parse passes that mutate
 * args — e.g. `inferSequentialDates` — can regenerate it consistently. */
export function commandSummary(spec: CommandSpec, args: Record<string, SlotValue>): string {
  return spec.describe?.(args) ?? defaultSummary(spec.name, args)
}

/** Required, non-flag slots not present in `args`. Exported for the same
 * reason as `commandSummary`: to recompute after a pass fills a slot. */
export function computeMissingRequired(
  spec: CommandSpec,
  args: Record<string, SlotValue>,
): string[] {
  return spec.slots
    .filter((slot) => slot.type !== 'flag' && slot.required && !(slot.name in args))
    .map((slot) => slot.name)
}

/**
 * Parses one utterance against an app's command registry.
 *
 * Segments split on punctuation and spoken connectors; a segment that starts
 * with a known command phrase opens a new command, and every following
 * segment that doesn't is treated as more detail for the current one (that's
 * how "create workout, 30 minutes, upper body" hangs together). Slots
 * extract in fixed order — flags, durations, dates, counted enums, enums,
 * numbers, then free text last, over whatever tokens remain — so free-text
 * capture can never swallow a date or a count.
 */
export function parseUtterance(
  utterance: string,
  commands: readonly CommandSpec[],
  ctx: ParseContext,
): ParseResult {
  const segments = segmentUtteranceWithConnectors(utterance)

  type Open = { spec: CommandSpec; fragments: Fragment[]; link: ConnectorClass }
  const opened: Open[] = []
  const unmatched: string[] = []

  for (const segment of segments) {
    const tokens = stripLeadingFillers(segment.text.split(' '))
    const match = matchCommandPhrase(tokens, commands)
    if (match) {
      const rest = tokens.slice(match.phraseLength)
      opened.push({
        spec: match.spec,
        fragments: rest.length > 0 ? [{ tokens: rest, consumed: rest.map(() => false) }] : [],
        // The connector opening this segment is the link to the previous
        // command; the first command's link stays null regardless.
        link: opened.length === 0 ? null : segment.connector,
      })
    } else if (
      opened.length > 0 &&
      segment.connector !== null &&
      opened[opened.length - 1]!.spec.continuable
    ) {
      // Connector-opened segment with no trigger phrase continuing a
      // continuable command: a fresh instance of the same command.
      opened.push({
        spec: opened[opened.length - 1]!.spec,
        fragments: [{ tokens, consumed: tokens.map(() => false) }],
        link: segment.connector,
      })
    } else if (opened.length > 0) {
      opened[opened.length - 1]!.fragments.push({
        tokens,
        consumed: tokens.map(() => false),
      })
    } else {
      unmatched.push(segment.text)
    }
  }

  const EXTRACTION_ORDER: Array<SlotSpec['type']> = [
    'flag',
    'duration',
    'date',
    'countedEnum',
    'enum',
    'number',
    'text',
  ]

  const parsed: ParsedCommand[] = opened.map(({ spec, fragments }) => {
    const args: Record<string, SlotValue> = {}
    for (const type of EXTRACTION_ORDER) {
      for (const slot of spec.slots) {
        if (slot.type !== type) continue
        const value = extractSlot(slot, fragments, ctx)
        if (value !== undefined) args[slot.name] = value
      }
    }
    return {
      name: spec.name,
      args,
      missingRequired: computeMissingRequired(spec, args),
      summary: commandSummary(spec, args),
    }
  })

  return { commands: parsed, unmatched, links: opened.map((open) => open.link) }
}
