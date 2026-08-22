// Date and duration recognition — the "no LLM" replacement for what a model
// would otherwise infer. All calendar math runs on ISO `YYYY-MM-DD` strings
// through UTC, so device timezone never shifts a date. The caller supplies
// "today" (and optional app context) via ParseDateContext; this module never
// reads the system clock, which also keeps every test deterministic.

import { findNumbers, parseNumberWord } from './numbers'

export type ParseDateContext = {
  /** Reference date, ISO `YYYY-MM-DD`. All relative expressions resolve against this. */
  today: string
  /**
   * App-defined spoken aliases → ISO dates. This is how app context enters
   * date resolution deterministically: travel-copilot can pass
   * `{ arrival: subtripStart }` so "on arrival" resolves to a real date.
   */
  dateAliases?: Record<string, string>
  /**
   * Optional window (e.g. the active trip's dates). Bare day-of-month
   * expressions ("the 26th") prefer the occurrence inside this range before
   * falling back to the next occurrence after `today`.
   */
  range?: { start: string; end: string }
}

function isoToUtc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

function utcToIso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(iso: string, days: number): string {
  const date = isoToUtc(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return utcToIso(date)
}

/** Shift an ISO `YYYY-MM-DD` date by whole days (negative to go back).
 * Exported for cross-command date inference (infer.ts). */
export function shiftIsoDate(iso: string, days: number): string {
  return addDays(iso, days)
}

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
}

/** Next date (strictly after `today`) falling on the given weekday. */
function nextWeekday(today: string, weekday: number): string {
  const todayDow = isoToUtc(today).getUTCDay()
  const delta = ((weekday - todayDow + 7) % 7) || 7
  return addDays(today, delta)
}

/** Builds a valid ISO date or null if the day overflows the month. */
function buildIso(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return utcToIso(date)
}

/** "the 26th" → the in-range occurrence if ctx.range covers one, else the
 * first occurrence on/after today (rolling into next month/year as needed). */
function resolveDayOfMonth(day: number, ctx: ParseDateContext): string | null {
  if (day < 1 || day > 31) return null

  if (ctx.range) {
    let cursor = ctx.range.start
    // Bounded walk (range is a trip, not a century): first matching day in range.
    for (let i = 0; i < 400 && cursor <= ctx.range.end; i++) {
      if (isoToUtc(cursor).getUTCDate() === day) return cursor
      cursor = addDays(cursor, 1)
    }
  }

  const today = isoToUtc(ctx.today)
  for (let offset = 0; offset < 3; offset++) {
    const candidate = buildIso(
      today.getUTCFullYear(),
      today.getUTCMonth() + 1 + offset,
      day,
    )
    if (candidate && candidate >= ctx.today) return candidate
  }
  return null
}

/** "march 26" → next occurrence on/after today (rolls to next year if past). */
function resolveMonthDay(month: number, day: number, ctx: ParseDateContext): string | null {
  const year = isoToUtc(ctx.today).getUTCFullYear()
  const thisYear = buildIso(year, month, day)
  if (thisYear && thisYear >= ctx.today) return thisYear
  return buildIso(year + 1, month, day)
}

export type DateMatch = {
  index: number
  length: number
  iso: string
}

// Ordinal day token: "26th", or bare digits 1–31 when preceded by "the"
// ("on the 6" — speech recognizers routinely drop the ordinal suffix). The
// bare form REQUIRES the article: a naked digit with no "the" stays a plain
// number so durations and counts don't turn into dates.
function dayOfMonthAt(tokens: readonly string[], i: number): number | null {
  const token = tokens[i]!
  if (/^\d+(st|nd|rd|th)$/.test(token)) return parseNumberWord(token)
  if (/^\d{1,2}$/.test(token) && tokens[i - 1] === 'the') {
    return parseInt(token, 10)
  }
  return null
}

/**
 * Finds the first date expression in a token list. Recognized forms:
 * app aliases from `ctx.dateAliases` ("arrival"), "today", "tomorrow",
 * "day after tomorrow", weekday names ("monday", "next friday"),
 * day-of-month ("the 26th", "26th"), month + day ("march 26", "26 march",
 * "march 26th"), and literal ISO dates. A leading "on"/"the" is folded into
 * the match so callers can mark those tokens consumed too.
 */
export function parseDateExpression(
  tokens: readonly string[],
  ctx: ParseDateContext,
): DateMatch | null {
  for (let i = 0; i < tokens.length; i++) {
    const match = matchDateAt(tokens, i, ctx)
    if (!match) continue
    // Fold a directly-preceding preposition/article chain into the match.
    let start = match.index
    while (start > 0 && (tokens[start - 1] === 'on' || tokens[start - 1] === 'the')) {
      start -= 1
    }
    return { index: start, length: match.index + match.length - start, iso: match.iso }
  }
  return null
}

function matchDateAt(
  tokens: readonly string[],
  i: number,
  ctx: ParseDateContext,
): DateMatch | null {
  const token = tokens[i]!
  const next = tokens[i + 1]

  const alias = ctx.dateAliases?.[token]
  if (alias) return { index: i, length: 1, iso: alias }

  if (/^\d{4}-\d{2}-\d{2}$/.test(token)) return { index: i, length: 1, iso: token }

  if (token === 'today' || token === 'tonight') return { index: i, length: 1, iso: ctx.today }
  if (token === 'tomorrow') return { index: i, length: 1, iso: addDays(ctx.today, 1) }
  if (token === 'day' && next === 'after' && tokens[i + 2] === 'tomorrow') {
    return { index: i, length: 3, iso: addDays(ctx.today, 2) }
  }

  if (token === 'next' && next !== undefined && next in WEEKDAYS) {
    return { index: i, length: 2, iso: nextWeekday(ctx.today, WEEKDAYS[next]!) }
  }
  if (token in WEEKDAYS) {
    return { index: i, length: 1, iso: nextWeekday(ctx.today, WEEKDAYS[token]!) }
  }

  if (token in MONTHS && next !== undefined) {
    const day = parseNumberWord(next)
    if (day !== null && day >= 1 && day <= 31) {
      const iso = resolveMonthDay(MONTHS[token]!, day, ctx)
      if (iso) return { index: i, length: 2, iso }
    }
  }
  const dayThenMonth = parseNumberWord(token)
  if (dayThenMonth !== null && next !== undefined && next in MONTHS) {
    const iso = resolveMonthDay(MONTHS[next]!, dayThenMonth, ctx)
    if (iso) return { index: i, length: 2, iso }
  }

  const ordinalDay = dayOfMonthAt(tokens, i)
  if (ordinalDay !== null) {
    const iso = resolveDayOfMonth(ordinalDay, ctx)
    if (iso) return { index: i, length: 1, iso }
  }

  return null
}

export type DurationUnit = 'minutes' | 'nights' | 'days'

export type DurationMatch = {
  index: number
  length: number
  value: number
  unit: DurationUnit
}

const TIME_UNITS: Record<string, { unit: DurationUnit; factor: number }> = {
  minute: { unit: 'minutes', factor: 1 },
  minutes: { unit: 'minutes', factor: 1 },
  min: { unit: 'minutes', factor: 1 },
  mins: { unit: 'minutes', factor: 1 },
  hour: { unit: 'minutes', factor: 60 },
  hours: { unit: 'minutes', factor: 60 },
  hr: { unit: 'minutes', factor: 60 },
  hrs: { unit: 'minutes', factor: 60 },
}

const STAY_UNITS: Record<string, { unit: DurationUnit; factor: number }> = {
  night: { unit: 'nights', factor: 1 },
  nights: { unit: 'nights', factor: 1 },
  day: { unit: 'days', factor: 1 },
  days: { unit: 'days', factor: 1 },
}

/**
 * Finds the first duration in a token list. `kind` picks the unit family:
 * 'time' → minutes/hours (normalized to minutes), 'stay' → nights/days
 * (kept distinct — a 4-night stay is not a 4-day one). Also understands
 * "half an hour" and "an hour" / "an hour and a half".
 */
export function findDuration(
  tokens: readonly string[],
  kind: 'time' | 'stay',
): DurationMatch | null {
  const units = kind === 'time' ? TIME_UNITS : STAY_UNITS

  if (kind === 'time') {
    for (let i = 0; i < tokens.length; i++) {
      // "half an hour"
      if (tokens[i] === 'half' && tokens[i + 1] === 'an' && tokens[i + 2] === 'hour') {
        return { index: i, length: 3, value: 30, unit: 'minutes' }
      }
      // "an hour" / "an hour and a half"
      if (tokens[i] === 'an' && tokens[i + 1] === 'hour') {
        if (tokens[i + 2] === 'and' && tokens[i + 3] === 'a' && tokens[i + 4] === 'half') {
          return { index: i, length: 5, value: 90, unit: 'minutes' }
        }
        return { index: i, length: 2, value: 60, unit: 'minutes' }
      }
    }
  }

  for (const num of findNumbers(tokens)) {
    const unitToken = tokens[num.index + num.length]
    if (unitToken === undefined) continue
    const spec = units[unitToken]
    if (!spec) continue
    return {
      index: num.index,
      length: num.length + 1,
      value: num.value * spec.factor,
      unit: spec.unit,
    }
  }
  return null
}
