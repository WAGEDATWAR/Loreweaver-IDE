# Loreweaver IDE

Android-first, local-first IDE for LLM roleplay assets — lorebooks, character cards, personas,
scenarios, prompt presets, regex packs, source corpora — with an agentic layer that proposes
reviewable patches instead of silently rewriting your work.

Successor shell to [Loreweaver](https://github.com/WAGEDATWAR/Loreweaver): TypeScript + React +
Vite + Capacitor, reusing its canonical-schema/adapter design. Package id `sh.loreweaver.ide`
(installs side-by-side with Loreweaver).

## Status

M0 (foundation): navigation shell (Library / Projects / Sessions / Settings), schema v5 with
Loreweaver v4 (`.lwproj`, incl. legacy `lorebook-studio`) migration, SillyTavern World Info
import, IndexedDB persistence, native **Anonrouter** and **Venice** provider registry with live
public model-catalog fetch. See `TODO.md` for milestones M1–M8.

## Develop

```
npm install
npm run dev        # web
npm test           # vitest unit gates
npm run build      # typecheck + web bundle
npm run apk:debug  # build + cap sync + gradle assembleDebug (needs JDK 21 + Android SDK)
```

Providers are bring-your-own-key; keys will live in the Android Keystore vault (M4), never in
project files or exports. No account, no telemetry, no backend.
