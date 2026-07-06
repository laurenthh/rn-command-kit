# Agent Memory

Before planning or making changes in this repo, read the shared cross-project memory vault at `../Memory` (an Obsidian vault also used by GitHub Copilot):

1. `../Memory/AI/Agent Instructions.md` — standing protocol, vault conventions, session log format. Read this first, every session.
2. `../Memory/Projects/rn-command-kit/rn-command-kit Context.md` — this package's design stance and integration status.
3. `../Memory/Cross-Repo/` — shared conventions, decisions (ADR-012 governs shared-package rules: zero deps, CommonJS, no native modules, structural types), and the Shared Tech Ledger.
4. The 2–3 most recent files in `../Memory/AI/sessions/`.

At the end of the session, write a log to `../Memory/AI/sessions/YYYY-MM-DD-claude[-N]-<slug>.md` per the template in `Agent Instructions.md`.

## Repo-specific constraints

- **Deterministic parsing only — no LLM, no network, no fuzzy matching.** This is the commissioning constraint (2026-07-06), not a placeholder until something smarter arrives. Coverage grows through registry phrases/synonyms in the consuming apps and, rarely, the primitive extractors here.
- **Zero runtime dependencies; nothing native.** Speech capture lives in consuming apps.
- The "commissioning example" tests in `__tests__/parser.test.ts` are the product contract — keep them green verbatim.
- Workflow: roadmap items in `ROADMAP.md` + `roadmap/`, same convention as rn-backup-kit (numbered items, completed docs in `roadmap/completed/`). Feature branches + PRs.
