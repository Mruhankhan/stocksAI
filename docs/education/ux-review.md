# Independent terminal UX review

## Checks performed

Local headless Microsoft Edge against localhost:4173, desktop 1440 × 900 and mobile 390 × 844. The desktop welcome and Help menu opened. The Market Terminal tour advanced through six lessons using its custom Next control. Escape removed the spotlight. The watchlist exercise disabled Next until an actual addition. Adding IBM through the visible field and plus button saved it in local storage, enabled Next and showed the success message. Back returned to the first lesson. Reload after exit did not show onboarding again.

At mobile width the dedicated Help button occupied a visible rectangle at the lower right. The desktop rail button remained offscreen as expected while navigation was closed. Mobile tour progression was not independently verified.

## Educational assessment

The four-part explanations give useful context for beginners. The quote, chart, benchmark and watchlist sequence follows a natural research workflow. The watchlist instruction originally suggested MSFT, which is in the default list. The example now suggests IBM and asks users to choose another ticker if already saved. The controller correctly explains duplicate rejection.

The contextual lessons identify candle-derived order-flow estimates and the dependency on provider coverage. Technical studies explain the moving-average periods, volume weighting, profile estimates and price padding. AI lessons distinguish local analysis, configured model routing and fallback. These descriptions were checked against source. Provider-backed analyses and live alerts were not independently verified.

## Issues and limitations

During a step transition, the previous Driver popover briefly exposed its default Previous, Done and 1 of 1 text alongside the custom controls. Check the footer hiding rule during transitions. Some lesson targets are small individual checkboxes or drawing buttons, which may be hard to identify under the overlay on narrow screens. The guide should keep enough adjacent context visible for each control.

The first attempt to add NVDA was rejected because NVDA is already a default watchlist symbol. The status message correctly asked for a different symbol. An IBM addition then succeeded. Actual drawing gestures, model requests, alert delivery and chart-data availability were not verified in this review.

## Integrated traversal

Using a separate local Vite server with hot reload disabled, headless Edge traversed the eight terminal-only tours. The 54 lesson targets rendered with the expected titles, including the order-flow, levels, model controls, drawing tools and navigation controls. The automation used the actual tutorial controls and submitted real forms in an isolated browser profile. Search, interval selection, comparison and watchlist actions unlocked their Next controls. The initial Indicators exercise could be blocked when the menu was already open. After the controller change, a retest confirmed the menu remained open and Next was enabled with an explanation.

The alert form saved an AAPL Above 200 threshold to local storage. The UI showed the triggered state against the available quote, and the same alert remained after reload. This checks storage and the visible triggered state. It does not establish delivery of future live notifications.

Drawing controls and contextual panels rendered during traversal. The automated traversal did not perform each drawing gesture, execute every external model request, or validate every provider response. The beginner and advanced paths include other workspaces and are outside this terminal-only traversal.
