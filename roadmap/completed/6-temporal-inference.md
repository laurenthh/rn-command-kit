# 6. Cross-command temporal inference

## Summary

Compound utterances routinely date only one command and leave an adjacent one implied — "one day of snowboarding **before** going to sapporo on the 23rd" means the snowboarding is the 22nd. v1 correctly parsed both commands but left the activity dateless (the confirm step surfaced the gap for the user to fill). This item fills that gap **deterministically**, from the spoken connector between the two commands — no LLM, consistent with the commissioning constraint.

## Shipped

- **Connector-preserving segmentation** (`normalize.ts`): `segmentUtteranceWithConnectors` returns each segment tagged with the connector that preceded it, classified as `'before'` | `'after'` | `null`. A single split regex captures the connector; a connector before a dropped empty segment carries forward (double-delimiter case). `segmentUtterance` is now a thin wrapper (text only), so existing callers are unaffected.
- **Link tracking** (`parser.ts`): `ParseResult.links` — the connector that opened each command, aligned to `commands` (`links[0]` always `null`). Extracted `commandSummary`/`computeMissingRequired` as exported helpers so a post-parse pass can regenerate them.
- **`inferSequentialDates(result, commands)`** (`infer.ts`), opt-in:
  - `A [before] B(dated)` → `A.date = B.date − span(A)`
  - `A(dated) [after] B` → `B.date = A.date + span(A)`
  - `span` = the command's `duration`/`kind:'stay'` value in days (default 1) — so "two days of skiing before the 23rd" starts the 21st.
  - Fills gaps only: never overrides a spoken date, never invents one without a dated neighbour; recomputes `missingRequired`/`summary` on the filled command.

## Key decision

**Separate, opt-in call — not folded into `parseUtterance`.** "Report don't guess" stays the parse default; an inferred date is still shown in `describePlan` for confirmation, so inference is convenience, not silent magic. This also keeps the v1 commissioning tests (parse-alone yields no guessed date) green verbatim, with inference asserted separately.

## Scope boundary

Adjacent pairs only (a command borrows from its immediate neighbour, not across a 3+ command chain). Revisit only if real usage produces chained cases; the no-LLM constraint stands regardless.
