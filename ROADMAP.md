# ROADMAP

| ID | Title | Status | Priority | Notes |
| --- | --- | --- | --- | --- |
| 1 | Core deterministic command parser | Done | High | Normalization/segmentation, number/date/duration primitives, registry-driven parser, confirm-then-execute plan layer. Both commissioning utterances pass verbatim. See `roadmap/completed/1-core-command-parser.md`. |
| 2 | gym-copilot adoption | Planned | High | Registry (`createWorkout`, `addExercises`, …) bound to `generateWorkoutWithOrchestrator` + `EXERCISE_CATALOG`; confirm sheet; text-input entry point first. Roadmap item lives in gym-copilot's own tracker when started. |
| 3 | travel-copilot adoption | Planned | High | Registry (`addSubtrip`, `addHotel`, `addActivity`) bound to the DB layer; active trip supplies `range` + `dateAliases.arrival`. Tracked in travel-copilot when started. |
| 4 | Speech capture wiring | Planned | Medium | `expo-speech-recognition` (on-device, offline-capable) in each consuming app, feeding transcripts to the existing text entry point. Stays out of this package. |
| 5 | Grammar extensions | Backlog | Medium | Date ranges ("from the 3rd to the 7th"), times of day, per-exercise set/rep counts, quantity units. Grow only against real utterances that failed — add the failing utterance as a test first. |
| 6 | Cross-command temporal inference | Done | Medium | `inferSequentialDates` (opt-in): "X before Y on the 23rd" → X gets the 22nd; "X on the 5th then Y" → Y gets the 6th. Deterministic, adjacent-pair, gap-fill only (never overrides/invents). Segmentation now preserves connectors. See `roadmap/completed/6-temporal-inference.md`. |
