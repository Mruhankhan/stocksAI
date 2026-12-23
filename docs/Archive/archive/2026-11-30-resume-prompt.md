# Resume prompt

> **Historical document.** File paths below are from before the 2026-12-05 restructure. See `docs/architecture/PROJECT_STRUCTURE.md` for the current layout.

Read `LEFT/README.md`, `git status`, and current active sessions before editing. Preserve all concurrent work; never stash, reset, clean, force checkout, rewrite history, or discard uncommitted changes. Commit only files you own or have reviewed. The user has previously authorized commit and push, with pulls as needed.

First fix the missing cinematic homepage layout: replace the obsolete rules in `src/cinematic/cinematic.css` for the current class names in `src/cinematic/CinematicApp.jsx` and its scene/component children. Ensure `.market-world` is a fixed full-viewport canvas, new sections have deliberate responsive layouts, navigation and controls work, and reduced-motion/WebGL fallbacks remain accessible. Rebuild `dist` so Python production serving sees the changes; verify in the browser before committing.

Then finish and independently review the backtesting and AI gateway work, exact metric integration, numeric/provider tests, desktop/mobile QA, production build, and documentation. The user's full original quantitative/cinematic brief remains authoritative. Do not claim live AI chat/failover or calculations work without testing them.
