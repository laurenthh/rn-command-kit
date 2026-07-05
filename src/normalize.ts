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
// punctuation. Matched as whole words on normalized text. "and then" must
// come before "then" so the longer form wins; bare "and" is deliberately NOT
// a connector ("an hour and a half", "push and pull" would shatter).
const CONNECTORS = ['and then', 'after that', 'afterwards', 'then', 'before', 'followed by']

/**
 * Splits an utterance into candidate command segments: on `;`/`,`/`.` and on
 * spoken connectors. Segments are already normalized. Empty segments are
 * dropped; deciding whether a segment starts a new command or continues the
 * previous one is the parser's job, not this function's.
 */
export function segmentUtterance(text: string): string[] {
  const normalized = normalizeUtterance(text)
  let marked = normalized
  for (const connector of CONNECTORS) {
    marked = marked.replace(new RegExp(`\\b${connector}\\b`, 'g'), ';')
  }
  return marked
    .split(/[;,.]/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
}
