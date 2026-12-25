# Research tutorial browser QA

The integrated tour definitions are imported from `frontend/tutorial/tours.js`
by `scripts/qa/education-research-qa.mjs`. The test uses headless Chrome
at 1440 × 900 against the local Vite server on port 4173.
Set `CHROME_PATH` to override the Chrome executable and
`TOUR_IDS` to select comma-separated tour IDs.

## Integrated pass

The parallel pass and targeted reruns recorded the following observations.
Spotlights were checked against the actual target element and viewport.
The test advanced using Next and checked the final dismissal. Backtest
and Analytics were rerun with the longer timeout.

| Tour | Recorded | Correct spotlight | Fallback |
| --- | ---: | ---: | ---: |
| Strategy | 29 | 29 | 0 |
| Explorer | 6 | 6 | 0 |
| Backtest | 7 | 2 | 5 |
| Replay | 19 | 6 | 13 |
| Analytics | 9 | 0 | 9 |
| Risk | 5 | 0 | 5 |
| Optimize | 7 | 6 | 1 |
| Paper | 8 | 8 | 0 |
| Total | 90 | 57 | 33 |

The Backtest and Analytics tours exceeded the initial 12-second
automation wait. A second Analytics pass traversed all nine fallback
lessons. An isolated Backtest check confirmed navigation from the
first spotlight to the second lesson's unavailable fallback. Browser
background throttling was disabled and the wait increased to 35 seconds
in the repeatable script. The targeted rerun completed both tours.

The test did not run a backtest or activate replay before traversing
the tours. Consequently result-dependent lessons used fallbacks.
See [live workflow QA](qa-live.md) for checks with actual local
historical data and simulated orders.
