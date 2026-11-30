# StocksAI handoff

Last checkpoint: `ce42213` on `main`, followed by this handoff commit.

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

1. **Homepage visibility and styling — highest priority.** `src/cinematic/cinematic.css` still targets the old `chapter-*` classes. The new `CinematicApp.jsx` uses `story-scene`, `market-world`, `opening-copy`, `scene-heading`, `scene-button`, `workbench-layout`, and other new class names. Add their complete layout, canvas sizing (`position: fixed; inset: 0; width/height: 100%`), header/mobile navigation, panels, responsive layout, focus styles, and reduced-motion rules. This is why the new cinematic experience was not visible properly.
2. **Backtesting integration.** Review and test the quantitative agent's engine and numeric tests. `metrics.js` is present at `ce42213`. Connect fees, slippage, stop-loss, take-profit, and position sizing to real results. Preserve next-bar-open execution. Use `expectancyReturn` for percentage expectancy, `maxConsecutiveLosses` for longest losing streak, and `valueAtRisk`/`conditionalValueAtRisk` (aliases `var`/`cvar`). Do not display null CAGR/Sharpe/Sortino/profit factor as zero. Check `ResearchWorkbench.jsx`, `ResearchIntelligence.jsx`, `BacktestScene.jsx`, `AnalysisScene.jsx`, and `Charts.jsx`.
3. **AI gateway.** Review NVIDIA-primary and FreeLLMAPI-fallback implementation and tests. Both model catalogs were reachable, but live paid chat and real failover were not verified. Do not claim live failover based on mocks. Use `FREELLMAPI_DEFAULT_MODEL`; do not expose credentials. Existing backend API is `http://127.0.0.1:3001/v1`, separate from the dashboard.
4. **Browser QA.** Check screenshots at desktop and mobile sizes, page scroll, menu, links, form, charts, console, network, reduced motion, WebGL fallback/context loss, and scene teardown. Preview tooling was on port 4175; normal Vite is 4173.
5. **Verification and documentation.** Run `npm test`, `npm run build`, and the Python tests. Investigate `.env` parse warnings without printing or unnecessarily changing secrets. Update README and provider documentation with verified behavior only.
6. **Final checkpoint.** Pull with `git pull --rebase` only when the working tree is clean and no other session is editing the same files. Never stash, reset, clean, force checkout, force push, or discard another session's work. Commit only files you changed or reviewed, then push with the user's permission.

## Important implementation notes

- The active homepage is React/R3F; `MarketWorld.jsx` uses original procedural financial geometry and no external textures.
- The working tree was clean before this handoff. Two background implementation agents existed in the original session; their work had not arrived when this was written. Inspect current Git status and active sessions before continuing.
- Existing visual checkpoint: `31b9473 feat: add quantitative market world and research journey`.
- The broader terminal/order-flow/AIS/portfolio features in the original brief remain unimplemented.
- See `NEXT_SESSION.md` for a prompt to resume.
