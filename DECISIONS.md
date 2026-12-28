# Decisions

- D-1 **Option C shell.** TypeScript + React + Vite + Capacitor; Loreweaver's pure core/adapter
  design is ported, its vanilla shell is not. (2026-12-28, author-approved.)
- D-2 **Side-by-side package** `sh.loreweaver.ide`; data moves by import, never silent takeover.
- D-3 **Schema v5.** Assets (lorebook/character/persona/scenario/preset/regex/template/style
  guide/corpus/collection) + project manifests + sessions. V4 migration preserves entry ids
  verbatim (often numeric strings) and promotes advanced ST fields from
  `extensions.sourceFields` to typed fields. Migrations append-only.
- D-4 **Anonrouter and Venice are native providers**, listed first. Anonrouter:
  `https://api.anonrouter.ai/v1`, public privacy-labelled catalog, no automatic retries.
  Venice: `https://api.venice.ai/api/v1`, live `model_spec`, traits, `venice_parameters`.
  Keys in Android Keystore (M4); never in workspace/export/log.
- D-5 **Agent changes are patches.** Propose-only by default, per-hunk review, checkpoint
  snapshot before apply, audit attribution. UI and agents share one typed command bus.
- D-6 **Local-first locked.** No account, no telemetry, no required backend. Sync, if any, is
  opt-in file/WebDAV/Git.
- D-7 **Capacitor 7 / JDK 21 / SDK 35** pinned for M0; upgrade deliberately, not by drift.

## D-8 Visual redesign direction (2026-12-28, user)
Move the visual language toward modern agentic IDEs (dense panes, command
palette, session/agent presence, status surfaces) while keeping a small,
recognizable thread of Loreweaver's aesthetics (palette/typography accents).
Schedule as its own pass once M1/M2 surfaces exist to redesign against.

## D-9 Storage stays IndexedDB for v5 (2026-12-28)
Workspace + snapshots (max 20) in IndexedDB; export file is the portable
backup. Revisit Capacitor SQLite only if 10k-entry libraries show jank in M2
virtualization benchmarks. Schema freeze is v5 as shipped in M0/M1.

## D-10 Paseo as IDE reference (2026-12-28, user)
For IDE surfaces, take major inspiration from Paseo (getpaseo/paseo, the
agentic development environment) where applicable:
- Workspaces per task; sidebar rows with live status (running/waiting/done),
  diff stats and provider/model at a glance.
- Command Center (palette) as primary navigation/action surface.
- Changes pane: one folded diff review surface for agent edits (our M4
  propose-only patches land here, per-hunk accept/reject).
- Split panes arranged by the user; mobile capsule controls, full parity.
- Composer with provider/model pills and slash commands for agent sessions.
- Archive/recovery instead of destructive delete; no telemetry, local-first.
Keep a small thread of Loreweaver aesthetics (violet accent, ◈ mark) per D-8.

## D-11 Presentation is an eval dimension (2026-12-28, user)
UI/layout/presentation are evaluated like behavior: contrast ratios for both
themes and redesign commitments (capsule nav, wide sidebar, split panes,
touch targets, status surfaces, Command Center) run as presentation evals in
the Evals panel and unit tests. Redesign pass applied in M5: neutral IDE
chrome tokens, floating capsule nav on mobile, left sidebar ≥900px, denser
radius, violet accent thread kept (D-8/D-10).

## D-12 Chat-first shell; presentation eval is Muse's job (2026-12-28, user correction)
The app must feel like an agentic IDE (Paseo/Cursor/Codex), not a form app:
home is a chat composer with recipe/provider/model pills and asset scope;
sending creates and opens an agent session. Presentation evaluation is done
by Muse reading layouts and screen captures (scripts/shots.mjs, Playwright)
before shipping — NOT a user-facing feature; the in-app presentation panel
was removed in 0.6.1 (contrast checks remain as internal unit tests).

## D-13 Projects are workspaces (2026-12-28, user)
A project/workspace holds the files, context and sessions for current work:
hierarchical tree (kind groups → assets → lorebook entries, plus sessions),
add/remove via library picker or direct import into the workspace, workspace
context + spoiler cutoff given to agents, active workspace scopes chat.
Field editing is for manual card/entry work; JSON source view/edit is
available beside it (asset detail, lorebook editor, character editor).
- Chat flow: a chat started with no workspace creates a new workspace
  (scoped files + opening prompt as context, becomes active); selecting an
  existing workspace continues it. App flow orients around quick-start new
  project vs continue active one.
