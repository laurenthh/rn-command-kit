# rn-command-kit

Voice/text command parsing for the copilot apps: an utterance goes in, an ordered list of **validated, typed app commands** comes out — ready to show for confirmation and then execute against the app's own services.

```
"create workout, 30 minutes, upper body; add two chest exercises, include warmups"
        │ (speech → text happens in the app, e.g. expo-speech-recognition)
        ▼
parseUtterance(text, registry, { today })
        ▼
[ createWorkout { duration: 30 min, focus: upper-body },
  addExercises  { groups: [2× chest], warmups: true } ]
        ▼
describePlan(...)  →  show to user  →  confirm  →  executePlan(...)
```

## Design stance (read before extending)

- **Deterministic, no LLM.** A grammar over app-declared command specs. Same input → same output, testable to the token, fully offline, zero latency/cost/rate-limit. Anything not understood is *reported* (`unmatched`, `missingRequired`), never guessed.
- **Zero runtime dependencies, no native modules.** Same packaging rules as `rn-backup-kit` (see the Memory vault, ADR-012): CommonJS output, structural types, anything native (microphone, speech recognition) is the consuming app's job. This package is text-in.
- **Confirm before execute.** Voice is lossy and these commands mutate SQLite. The contract is parse → `describePlan` → user confirms → `executePlan`. Don't wire parse output straight into writes.

## Quick start

```ts
import { parseUtterance, describePlan, executePlan, type CommandSpec } from 'rn-command-kit'

const commands: CommandSpec[] = [
  {
    name: 'createWorkout',
    phrases: ['create workout', 'new workout'],          // spoken triggers, normalized form
    slots: [
      { name: 'duration', type: 'duration', kind: 'time' },  // "30 minutes", "half an hour"
      { name: 'focus', type: 'enum', values: { 'upper-body': ['upper body', 'upper'] } },
    ],
  },
]

const result = parseUtterance(transcript, commands, { today: '2026-07-06' })
// → show describePlan(result) in a confirm sheet …
const report = await executePlan(result, {
  createWorkout: async (args) => myWorkoutService.create(args),
})
```

## Slot types

| Type | Speech it captures | Value shape |
|---|---|---|
| `duration` (`kind: 'time'`) | "30 minutes", "an hour and a half" | `{ value: 90, unit: 'minutes' }` |
| `duration` (`kind: 'stay'`) | "for 4 nights", "one day" | `{ value: 4, unit: 'nights' \| 'days' }` |
| `date` | "tomorrow", "next friday", "on the 26th", "march 26", "on arrival"* | ISO `YYYY-MM-DD` |
| `number` | "3", "twenty five" | `number` |
| `enum` | first synonym found | canonical `string` |
| `countedEnum` | repeated "\<count\> \<category\>" pairs: "two chest, 2 push pull" | `Array<{ value, count }>` |
| `flag` | trigger phrase present: "include warmups" | `true` |
| `text` | free capture after a preposition ("at the asakusa grand hotel") | `string` |

\* via `ParseContext.dateAliases` — see below.

## Context: how dates get resolved without an LLM

`parseUtterance`'s third argument is where app knowledge enters:

```ts
{
  today: '2026-07-06',                                  // required; never reads the clock
  dateAliases: { arrival: subtrip.startDate },          // "on arrival" → real date
  range: { start: trip.startDate, end: trip.endDate },  // "the 2nd" prefers the in-trip 2nd
}
```

All date math is UTC over ISO strings — device timezone never shifts a date, and every test is reproducible.

## Integrating into an app (the recipe)

1. **Define the registry** in the app (e.g. `src/services/voice/commands.ts`): one `CommandSpec` per action, phrases in normalized form (lowercase, no punctuation, hyphens as spaces). The registry lives in the *app* — this package has no idea what a workout or a subtrip is.
2. **Bind executors to existing services** — don't create new write paths:
   - **gym-copilot**: `createWorkout` → `generateWorkoutWithOrchestrator` (`src/services/workout-generation/orchestrator.ts`); exercise categories should map onto `EXERCISE_CATALOG` metadata.
   - **travel-copilot**: `addSubtrip`/`addHotel`/`addActivity` → the existing DB layer under `src/database/`; pass the active trip's dates as `range` and its start as `dateAliases.arrival`.
3. **Confirmation UI**: render `describePlan(result)` lines in a sheet with Confirm/Cancel. Only call `executePlan` on confirm. Show `unmatched`/`missing:` lines — they're the parser saying "I didn't get this," which beats silently doing half of what was said.
4. **Speech input** (optional, can ship later — a text field exercises the whole pipeline): `expo-speech-recognition` for on-device platform recognition. Keep it in the app; never add it as a dependency here.
5. **Test config**: consuming Jest apps need `"rn-command-kit/dist/"` in `transformIgnorePatterns` if installed via a path that Jest's default node_modules pattern misses (same gotcha as rn-backup-kit — vault ADR-012).
6. Write acceptance tests in the app with real utterances you'd actually say — the registry is the part that will need tuning, and utterance tests are how phrases/synonyms grow safely.

## Notes for AI agents working here

- Read `../Memory/AI/Agent Instructions.md` first (vault protocol); this repo follows the same session/roadmap conventions as its siblings — see `CLAUDE.md`.
- **Extending coverage means extending the app's registry** (phrases, synonyms, slots) or, rarely, the primitive extractors here (`dates.ts`, `numbers.ts`). It does *not* mean adding an LLM call, a dependency, or fuzzy matching that can silently mis-fire — "no AI, deterministic, report-don't-guess" is the commissioning constraint (2026-07-06 session log), not an implementation accident.
- The two utterances in `__tests__/parser.test.ts` marked "commissioning example" are the product contract. They must stay green verbatim.
- Keep the package text-in: microphone/speech-recognition wiring belongs in consuming apps.

## Cross-command date inference (opt-in)

Compound utterances often date only one command and leave a neighbour implied: "one day of snowboarding *before* going to sapporo on the 23rd" means the snowboarding is the 22nd. `inferSequentialDates` fills such gaps deterministically from the spoken connector between adjacent commands:

```ts
import { parseUtterance, inferSequentialDates } from 'rn-command-kit'

const parsed = parseUtterance(transcript, commands, ctx)  // snowboarding has no date
const filled = inferSequentialDates(parsed, commands)      // snowboarding → the 22nd
```

- `A before B(dated)` → `A.date = B.date − span(A)`; `A(dated) then B` → `B.date = A.date + span(A)`, where `span` is the command's stay-duration in days (default 1, so a 2-day activity before the 23rd starts the 21st).
- **Only fills gaps** — never overrides a date the speaker gave, never invents one without a dated neighbour. It's a separate call precisely so "report don't guess" stays the parse default; an inferred date still appears in `describePlan` for confirmation.

## Known limitations (deliberate)

- English only. Synonyms are exact-match after normalization — no fuzzy/phonetic matching (a wrong guess writing to the DB is worse than a reported miss).
- One value per slot except `countedEnum`.
- Inference is adjacent-pair only (a command borrows from its immediate neighbour, not across a chain).
