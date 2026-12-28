# Changelog

## 0.1.0 — M0 foundation (2026-12-28)
- TypeScript/React/Vite/Capacitor shell: Library, Projects, Sessions, Settings.
- Schema v5 (assets, project manifests, sessions); Loreweaver v4 `.lwproj` migration
  preserving ids and promoting advanced fields; SillyTavern World Info import.
- IndexedDB persistence with sample workspace (Aurora Vale).
- Native Anonrouter + Venice provider registry with live public model-catalog fetch.
- Debug APK built and verified (sh.loreweaver.ide 0.1.0, minSdk 26, 3.4 MB):
  Gradle resolves/downloads fine once other_tcp is Ask, but its worker daemons
  cannot connect over localhost in the Muse environment, so packaging finishes
  via scripts/manual-apk.py (javac + d8 + zipalign + apksigner). CI on GitHub
  uses normal Gradle. Note: Muse's GitHub integration is read-only for contents;
  pushing requires manual upload.
- Fixed startup crash in first APK: manual packaging missed runtime-only
  dependency classes (emoji2 flatbuffer, concurrent-futures, listenablefuture)
  touched by App Startup initializers. Dex now verified with zero missing
  class references; debug signing key is persistent for upgrade installs.

## 0.2.0 — M1 library & projects (2026-12-28)
- All asset kinds creatable/editable (name, description, tags, body; character
  fields; entry add/edit/enable/delete basics), duplicate/delete with snapshot.
- Collections with members; saved smart filters.
- Project manifests editable: members, roles, build targets, spoiler cutoff,
  Build exports per target.
- Full adapters with round-trip tests: SillyTavern World Info, Chub
  (dual-spelled), Risu (array), character_book, card JSON V2/V3, PNG ccv3/chara
  chunks, CHARX. Import accepts PNG/CHARX/card JSON in addition to M0 formats.
- Snapshots (auto before import/delete/reset) + restore in Settings.

## 0.3.0 — M2 lorebook IDE (2026-12-28)
- Lorebook editor: entry pane + CodeMirror 6 markdown content editor, advanced
  fields (position/depth/role/selective logic/probability/group/sticky/
  cooldown/delay/scan depth/recursion), backlinks.
- Problems panel (dead entries, invalid regex, collisions, duplicates,
  over-budget) with quick fixes.
- Activation simulation (constant/key/selective/recursion/group scoring,
  budget) + prompt inspector by position.
- Refactoring: bulk replace, rename key, merge checked entries, split entry.
- Mention graph. Command Center palette + status bar; Paseo-inspired IDE
  chrome (D-10) keeping the Loreweaver violet thread. CodeMirror lazy-loaded.

## 0.4.0 — M3 character IDE (2026-12-28)
- Character editor: full card parity (nickname, creator, version, tags,
  talkativeness, depth prompt), avatar upload/preview, per-field token counts.
- Greetings tab: first message, alternate + group-only greetings CRUD.
- Regex bench: SillyTavern regex_scripts editing (placement chips, enable/
  disable) with live sample run, replacement counts and error reporting.
- Books & builds: multi-book attach, jump to book editor, PNG card built on
  avatar (ccv3+chara), CHARX with avatar entry, card V2/V3 JSON. Regex
  scripts and card extensions preserved through builds and re-import.

## 0.5.0 — M4 agent core (2026-12-28)
- Keystore vault: native Capacitor plugin, AES-256-GCM with Android Keystore
  key; keys never in workspace/exports/logs. Web fallback memory-only.
- Anonrouter + Venice chat (OpenAI-compatible, tool calling, venice_parameters,
  ignored-parameter warnings, no automatic retries), live model picker pills.
- Agent sessions: recipes (Lore Architect, Character Smith, Continuity
  Auditor, Key Tuner), scoped assets, context inspector, usage notes.
- Propose-only patches: tool calls become Changes-pane hunks with before/after
  diffs, per-hunk accept/reject, snapshot before apply, session status rows
  with waiting-change badges (Paseo patterns, D-10).

## 0.6.0 — M5 playtest, evals, redesign pass (2026-12-28)
- Playtest chat per character: greeting + alternate swipes, regenerate swipe,
  branch/fork at any turn, activation trace on every reply (what fired, why,
  token cost), flag-to-fix creates a Continuity Auditor agent session.
- Activation evals per lorebook: cases with must-fire/must-stay-silent and
  prompt assertions, coverage % and never-activated report.
- Presentation evals (D-11): WCAG contrast for both themes + redesign
  commitments, in-app and in unit tests.
- Redesign pass: neutral IDE tokens, floating capsule nav (mobile), left
  sidebar ≥900px, status bar repositioned, denser chrome, violet thread kept.

## 0.6.1 — Chat-first shell (2026-12-28)
- Home is now an agent chat composer (recipe/provider/model pills, asset
  scope chips, suggestions, recent sessions); sending creates + opens a
  session with Changes waiting. Chat is first in navigation.
- Removed user-facing presentation-eval panel (D-12); presentation is
  evaluated by screenshot review before shipping.
- Visual bug fixes from screenshot review: brand/Command wraps, status-bar
  wrap/overlap, capsule nav overflow, Export cut off on mobile, desktop
  sidebar buttons stretching, duplicate brand, truncated composer pills,
  duplicate Sessions heading, oversized recipe cards.

## 0.7.0 — Workspaces + JSON source (2026-12-28)
- Projects rethought as workspaces: hierarchical file tree (kind groups,
  assets, expandable lorebook entries, sessions), add from library or direct
  import into workspace, remove/role inline, workspace context + spoiler
  cutoff fed to agents, active workspace scopes the chat composer.
- JSON source view/edit beside field editors (asset detail, lorebook and
  character editors) with validation, revert, stable-id protection.
- Navigation: Projects → Workspaces.
