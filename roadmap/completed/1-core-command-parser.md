# 1. Core deterministic command parser

## Summary

The founding item: parse a spoken/typed utterance into an ordered list of validated app commands — **deterministically, with no LLM** (commissioning constraint: fully on-board capability, plus real logic for context and dates). The consuming app declares what can be said (a registry of `CommandSpec`s: trigger phrases + typed slots) and what each command does (executors bound to its existing services); this package owns everything between transcript and confirmed plan.

Packaging follows rn-backup-kit's proven rules (vault ADR-012): zero runtime dependencies, CommonJS output, structural types, nothing native — speech capture is the app's job, this package is text-in.

## Shipped

- `normalize.ts` — lowercase tokenization; utterance segmentation on punctuation and spoken connectors ("then", "before", "after that" — never bare "and").
- `numbers.ts` — digits, ordinals ("26th"), number words incl. compounds ("twenty five").
- `dates.ts` — today/tomorrow/weekdays, day-of-month, month+day with year rollover, ISO literals; durations (time → minutes; nights/days kept distinct). Context enters via `ParseDateContext`: caller-supplied `today` (never reads the clock), `dateAliases` ("on arrival" → real date), and `range` (bare "the 2nd" prefers the in-trip occurrence). All math UTC over ISO strings.
- `parser.ts` — segment→command assignment (longest phrase wins; non-matching segments continue the current command, which is how "create workout, 30 minutes, upper body" hangs together); slot extraction in fixed order (flag, duration, date, countedEnum, enum, number, text last) over consumption-tracked tokens; `missingRequired`/`unmatched` instead of guesses.
- `plan.ts` — `describePlan` for the confirm step; `executePlan` running app executors in order with prior results fed forward, skipping incomplete commands, stopping on first error.
- 27 tests, including both commissioning utterances verbatim as acceptance tests (gym: workout + counted exercise groups + warmups flag; travel: Osaka subtrip/castle activity/hotel nights, and the Niseko "before" split).

## Key decisions

- **Report-don't-guess**: a deterministic parser knows exactly what it didn't understand; surfacing that in the confirm UI beats any silent approximation. This is why there's no fuzzy matching.
- **Registry lives in the app**: the package has no domain knowledge; "chest" vs "subtrip" are app registry entries. Coverage tuning happens where the domain is.
- **Known limitation accepted**: no cross-command temporal inference ("snowboarding *before* the 23rd" doesn't infer the 22nd) — roadmap item 6, deliberately not v1.
