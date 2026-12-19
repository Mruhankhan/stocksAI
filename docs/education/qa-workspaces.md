# Workspace tutorial QA

Tested with Chrome via Playwright against http://127.0.0.1:4173, 1440×900 desktop with reduced motion and 390×844 mobile.

## Desktop

- Portfolio: Help opened, all 15 lesson popovers advanced, completion persisted in localStorage, Escape dismissed a fresh tour. All configured target selectors matched the DOM. No page errors observed.
- Maritime: Help opened, all 5 lessons advanced and completion persisted. Escape dismissed the first lesson. All targets matched. No page errors observed.
- Home: Help opened, all 7 lessons advanced and completion persisted. Escape dismissed the first lesson. All targets matched. No page errors observed.

These tests verified navigation and target presence. They did not verify every spotlight geometry or live market data.

## Mobile

Portfolio Help opened at 390 pixels with no document horizontal overflow. Clicking Build report failed because the Exposure table header intercepted pointer events over the button. Inspect the mobile portfolio controls layout and stacking. The mobile workflow test stopped at this failure, so maritime and home mobile interactions remain unverified.

## UX observations

Portfolio risk and tail-risk lessons currently highlight the same entire metrics grid. More specific highlights can improve focus. Before building a report, chart and metrics targets can be present but empty. A tour should prompt a report run or clearly explain the unpopulated state. Maritime live positions require a provider; the demo toggle offers a labeled simulated experience. Home strategy and workbench examples use illustrative candles.

## Additional mobile checks

At 390×844, maritime and home Help menus opened without document horizontal overflow. The maritime demo toggle displayed its simulated banner. Changing the home fast EMA to 8 and running the illustrative backtest displayed results. Injecting a mobile grid override for the portfolio workspace allowed Build report to receive clicks and show its loading status. Live data completion was not verified.

## Live backend follow-up

With the local backend running, desktop 1440×900 and mobile 390×844 Build report clicks both succeeded. Each report showed 504 shared daily closes, three positions, total return 25.99%, annualized volatility 17.83%, and maximum drawdown −17.15%. No page errors were observed. Adding AAPL and editing the SPY weight produced a four-position report.

A defect was observed when SPY is both a holding and the benchmark. The benchmark panel said SPY data unavailable despite SPY being in the report. The source sets benchmarkSymbol to null when the benchmark is already among allocated holdings. Retain the existing holding weight and pass the benchmark symbol whenever its candles are available.

Maritime reported AIS UNAVAILABLE and requested AISSTREAM_API_KEY configuration. Enabling the demo fleet showed its simulated banner. Live vessel tracking remains unverified without a key.

## Fix verification

Retested after the benchmark and responsive grid fixes in Chrome Playwright with no injected CSS. Build report was clickable at 390×844 and 1440×900. Both runs completed using 504 shared daily closes. With SPY held and selected as benchmark, the panel displayed beta 0.97, annualized alpha 2.90%, correlation 0.97, annualized tracking error 4.34%, portfolio return 25.99%, and SPY return 20.39%. No page errors were observed.

## Expanded integrated tour traversal

Chrome Playwright at 1440×900 with reduced motion traversed the current integrated tours.

- Portfolio 20 of 20 lessons, all spotlight popovers, after building a real report. Completion saved and no page errors.
- Maritime 8 of 8 lessons. Seven spotlight popovers and one fallback for the live vessel card because AIS was unavailable. Completion saved and no page errors.
- Home 7 of 7 lessons, all spotlight popovers. Completion saved and no page errors.

The unavailable maritime card fallback is expected without a selected live vessel. This traversal verifies navigation and rendered targets, with live AIS selection still untested.
