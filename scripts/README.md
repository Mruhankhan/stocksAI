# scripts/ — developer automation

One canonical copy of every tool. Application code never imports from here.

| Path | What it does |
|---|---|
| `start.ps1` / `start.bat` | Windows one-command launch: builds the frontend and runs the FastAPI backend on :4185 (`npm run stocksAI`). `-Dev` runs backend + Vite (:4173) in separate windows. `-Port`, `-FinImpulseToken`, `-NoBrowser` options |
| `qa/validate-structure.mjs` | Enforces the repository layout policy (`npm run validate:structure`; also run by CI). Rejects the retired root trees (`src/`, `providers/`, `research/`, `styles/`) and loose root files |
| `qa/aureon-qa.mjs` | AUREON browser QA (`npm run qa:aureon`; `STOCKSAI_QA_URL`, default :4296) |
| `qa/browser-check.mjs` | Older Puppeteer screenshot check driving an installed Chrome (`CHROME_PATH`, `QA_BASE`) |
| `qa/mobile-qa.mjs` / `qa/panel-layout.mjs` | Viewport and panel-layout QA captures (puppeteer-core) |
| `qa/tutorial-qa.mjs` | Drives every guided tour in a real browser; screenshots into `docs/tutorial-screenshots/` (generated at runtime, git-ignored) |
| `qa/education-inventory.mjs` | Regenerates `docs/education/target-inventory.md` from the lesson JSON in `docs/education/` + `frontend/tutorial/*-details.js` |
| `qa/education-research-qa.mjs` | Browser verification of the research tours against a running app |
| `utilities/multi_llm_stock_predictor.py` | Chart-screenshot → OpenAI + Gemini concurrent analysis → strict 8-point consensus (analysis only, never places orders). Extra deps: `utilities/requirements-predictor.txt` |
| `utilities/live_smoke.py` | Live smoke test of the keyless providers + a reproducible research experiment (`npm run smoke:live`; needs network + running backend) |
| `utilities/build-land-data.mjs` | Rebuilds `frontend/maritime/land.js` from the Natural Earth 110m land GeoJSON |
| `utilities/read-freellmapi-key.cjs` | Helper for reading the local FreeLLMAPI gateway key |

## Rules

- QA/verification tools live in `qa/`; operational tools live in `utilities/`.
- Scripts reference `frontend/` and `backend/` only — never the retired root
  trees.
- No temp/log output in the repo: write to the OS temp directory or the
  git-ignored `captures/`, `qa-output/`, `test-results/`.
