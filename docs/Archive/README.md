# StocksAI handoff

> **Archived.** This folder holds superseded handoff, audit and research
> documents. Paths such as `src/cinematic/` and `server.py` are historical;
> the authoritative layout is described in `docs/PROJECT_DIRECTORY_GUIDE.md`
> and `docs/ARCHITECTURE.md`. The consolidated handoffs from the former
> `docs/handoffs/` folder live here as well.

Last checkpoint: the quantitative backtesting engine (fixed execution ordering, compatibility wrapper, 32 deterministic tests) and the complete cinematic homepage styling landed on `main` after this file was written. Items 1 and 2 below are done and verified; the remaining items are unchanged.

## Start here

Run from the repository root:

```powershell
npm run dev
```

Open `http://127.0.0.1:4173/`. The homepage source entry is `src/cinematic/main.jsx`.

For the production build and backend:

```powershell
npm run build
python -I -m uvicorn server:app --host 127.0.0.1 --port 4185
```

The Python server prefers `dist/` when it exists. Rebuild before testing production. Stop old sessions/processes before shutting down; other sessions were active when this file was written.

## Remaining work

1. ~~**Homepage visibility and styling — highest priority.**~~ **Done.** `src/cinematic/cinematic.css` was rewritten for the current class names (fixed full-viewport `.market-world`, header/mobile navigation, scrims for readability, responsive layouts, focus styles, reduced-motion rules) and verified in Chrome at desktop and mobile sizes with zero console errors. A broken SVG `viewBox` in `Charts.jsx` was fixed at the same time.
2. ~~**Backtesting integration.**~~ **Done and audited (Phase 1).** `engine.js` execution was corrected (entry-candle protective exits, no same-candle re-entry after an exit, exclusive option bounds), `illustrativeBacktest.js` now delegates to the engine, the workbench forwards fees/slippage/stop/TP/size to real results, and `ResearchWorkbench.jsx`, `ResearchIntelligence.jsx`, and `BacktestScene.jsx` use `expectancyReturn`, `maxConsecutiveLosses`, `valueAtRisk`/`conditionalValueAtRisk`, and render null ratios as `—`. 37 deterministic tests pass in `tests/backtesting*.test.js`. Phase 1 audit additions: recovery factor and dollar-denominated max drawdown, risk-free-rate-independent volatility, null (never fabricated zero) trade statistics when no trades exist, `dataMode` integrity labeling (`synthetic`/`historical`/`simulated`/`unspecified`; the illustrative wrapper always reports `synthetic`), and calendar-gap warnings. Execution assumptions are documented in the `engine.js` header. A concurrent session's in-progress chart-fallback work (`app.js`, `providers/manager.py`, terminal files, README section) was left uncommitted and untouched.
3. **AI gateway.** Review the FreeLLMAPI implementation and tests. Verify live chat and failover behavior before making claims. Use `FREELLMAPI_DEFAULT_MODEL`; do not expose credentials. Existing backend API is `http://127.0.0.1:3001/v1`, separate from the dashboard.
4. **Browser QA.** Check screenshots at desktop and mobile sizes, page scroll, menu, links, form, charts, console, network, reduced motion, WebGL fallback/context loss, and scene teardown. Preview tooling was on port 4175; normal Vite is 4173.
5. **Verification and documentation.** Run `npm test`, `npm run build`, and the Python tests. Investigate `.env` parse warnings without printing or unnecessarily changing secrets. Update README and provider documentation with verified behavior only.
6. **Final checkpoint.** Pull with `git pull --rebase` only when the working tree is clean and no other session is editing the same files. Never stash, reset, clean, force checkout, force push, or discard another session's work. Commit only files you changed or reviewed, then push with the user's permission.

## Important implementation notes

- The active homepage is React/R3F; `MarketWorld.jsx` uses original procedural financial geometry and no external textures.
- The working tree was clean before this handoff. Two background implementation agents existed in the original session; their work had not arrived when this was written. Inspect current Git status and active sessions before continuing.
- Existing visual checkpoint: `31b9473 feat: add quantitative market world and research journey`.
- The broader terminal/order-flow/AIS/portfolio features in the original brief remain unimplemented.
- See `NEXT_SESSION.md` for a prompt to resume.
