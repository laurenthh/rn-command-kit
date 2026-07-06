// Text normalization + segmentation. Speech-recognizer output is messy:
// casing is arbitrary, hyphens/apostrophes vary ("push-pull", "let's"), and
// one utterance routinely carries several commands. Everything downstream
// works on lowercase tokens, so all string matching in this package is
// exact-match against normalized text.

/** Lowercase, strip apostrophes, turn hyphens/underscores into spaces, drop
 * any punctuation that isn't a segment delimiter, collapse whitespace. */
export function normalizeUtterance(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[-_/]/g, ' ')
    .replace(/[^a-z0-9;,.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Spoken connectors that mark "a new command starts here", in addition to
// punctuation. Matched as whole words on normalized text. Longer forms are
// listed first so they win the regex alternation ("and then" over "then");
// bare "and" is deliberately NOT a connector ("an hour and a half", "push
// and pull" would shatter).
const CONNECTORS = ['and then', 'after that', 'afterwards', 'followed by', 'then', 'before']

/**
 * A connector's temporal direction, used only by cross-command date
 * inference (see infer.ts). "before" links a command to a *later* one that
 * follows it in speech; everything else ("then", "after that", …) links a
 * command to an *earlier* one. Punctuation carries no direction (`null`).
 */
export type ConnectorClass = 'before' | 'after' | null

function classifyConnector(raw: string | undefined): ConnectorClass {
  if (raw === undefined) return null
  return raw === 'before' ? 'before' : 'after'
}

export type Segment = {
  text: string
  /** The connector that immediately preceded this segment, if any. */
  connector: ConnectorClass
}

// One regex splitting on punctuation OR a connector word, capturing the
// connector so String.split keeps it in the result array. Punctuation is in
// the non-capturing part, so it yields an `undefined` capture (→ null class).
const SPLITTER = new RegExp(
  `\\s*(?:[;,.]|\\b(${CONNECTORS.join('|')})\\b)\\s*`,
)

/**
 * Splits an utterance into candidate command segments, each tagged with the
 * connector that preceded it. Segments are normalized and non-empty; a
 * connector preceding a dropped empty segment carries forward to the next
 * real one so double delimiters ("X before. Y") don't lose the link.
 */
export function segmentUtteranceWithConnectors(text: string): Segment[] {
  const normalized = normalizeUtterance(text)
  const parts = normalized.split(new RegExp(SPLITTER, 'g'))

  const segments: Segment[] = []
  let pending: ConnectorClass = null
  for (let i = 0; i < parts.length; i += 2) {
    const raw = (parts[i] ?? '').trim()
    const connector = i === 0 ? null : classifyConnector(parts[i - 1])
    if (connector !== null) pending = connector
    if (raw.length === 0) continue
    segments.push({ text: raw, connector: pending })
    pending = null
  }
  return segments
}

/**
 * Segment text only — deciding whether a segment starts a new command or
 * continues the previous one is the parser's job, not this function's.
 */
export function segmentUtterance(text: string): string[] {
  return segmentUtteranceWithConnectors(text).map((segment) => segment.text)
}
