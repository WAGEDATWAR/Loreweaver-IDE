# TODO — milestones (each ends with an installable APK)

- [x] **M0 Foundation.** Shell, tokens/themes, schema v5 + v4 migration, ST import, IndexedDB,
  Anonrouter/Venice registry + live catalogs, CI, debug APK (built 2026-12-28 via
  scripts/manual-apk.py; GitHub repo exists but Muse integration is contents-read-only,
  so first push is a manual upload).
- [x] **M1 Library & projects.** All asset kinds editable, manifests with build targets,
  collections + saved filters, full adapters (ST/Chub/Risu/character_book/card V2+V3/PNG/CHARX)
  with round-trip tests, snapshots/backups. Storage: IndexedDB (D-9).
- [x] **M2 Lorebook IDE.** Entry pane + CodeMirror editor, advanced fields, problems +
  quick fixes, refactoring, mention graph/backlinks, simulation + prompt inspector.
  Command Center + status bar (Paseo-inspired, D-10).
- [x] **M3 Character IDE.** Card parity, greetings CRUD, avatar, regex bench,
  multi-book attach, PNG/CHARX/JSON builds with extension preservation.
- [x] **M4 Agent core.** Keystore vault plugin, Anonrouter/Venice chat + tools,
  recipes, propose-only Changes-pane patches, context inspector.
- [x] **M5 Playtest & evals.** Playtest chat + trace, swipes/branching, flag-to-fix,
  activation evals + coverage, presentation evals, redesign pass (D-11).
- [ ] **M6 Sources & canon.** Corpus ingestion, cited extraction, canon ledger, contradiction
  and coverage review, spoiler cutoffs.
- [ ] **M7 Android & release.** Share intents, SAF folders, notifications, shortcuts/widget,
  encrypted backups, signed release, onboarding, a11y pass.
- [ ] **M8 Stretch.** On-device embeddings, Git/WebDAV sync, recipe sharing, voice playtest,
  desktop shell.
