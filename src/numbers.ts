// Spoken-number recognition. Speech recognizers emit a mix of digits ("2")
// and words ("two", "twenty five"), so slot extraction needs both.

const UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
}

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
}

/** Parses one normalized token as a number: digits ("30"), digit ordinals
 * ("26th"), or number words ("two", "thirty"). Returns null otherwise. */
export function parseNumberWord(token: string): number | null {
  const ordinal = token.match(/^(\d+)(st|nd|rd|th)$/)
  if (ordinal) return parseInt(ordinal[1]!, 10)
  if (/^\d+$/.test(token)) return parseInt(token, 10)
  if (token in UNITS) return UNITS[token]!
  if (token in TENS) return TENS[token]!
  return null
}

export type NumberMatch = {
  /** Token index where the number starts. */
  index: number
  /** How many tokens it spans (2 for "twenty five"). */
  length: number
  value: number
}

/**
 * Finds every number in a token list, including two-token compounds like
 * "twenty five". Matches are non-overlapping, left to right.
 */
export function findNumbers(tokens: readonly string[]): NumberMatch[] {
  const matches: NumberMatch[] = []
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]!
    const value = parseNumberWord(token)
    if (value === null) {
      i += 1
      continue
    }
    // "twenty five" — tens word followed by a unit word.
    const next = tokens[i + 1]
    if (token in TENS && next !== undefined && next in UNITS && UNITS[next]! > 0) {
      matches.push({ index: i, length: 2, value: value + UNITS[next]! })
      i += 2
      continue
    }
    matches.push({ index: i, length: 1, value })
    i += 1
  }
  return matches
}
