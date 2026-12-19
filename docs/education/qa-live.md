# Live research workflow checks

Headless Chrome used the local Vite application on port 4173 and the
local backend on port 4185. The research history endpoint returned
HTTP 200. Each check used an isolated browser profile. All orders were
simulated in StocksAI.

## Backtest

1. Opened Backtesting with the default AAPL daily strategy.
2. Selected Run backtest and waited for the results body.
3. Confirmed the status read Results current.
4. Opened Analytics and Risk and confirmed both result bodies were
   visible and populated. This run showed $100,000 initial capital,
   $116,062 final equity and +16.06% total return. Risk showed
   historical VaR 95% of 0.02% and CVaR 95% of 0.48%.

The values describe this historical run and can change with data.
No assertion of investment performance is implied.

## Replay

1. Opened Replay, submitted the default start settings and confirmed
   the live replay controls appeared.
2. Entered quantity 1 on the buy market ticket and submitted. The
   order initially appeared as working.
3. Selected Next candle. The order showed filled at 167.14 and the
   account showed a long position of 1.
4. Selected Save session, End replay and Resume. The cursor returned
   to February 15, 2022, candle 1826 of 3041, with the filled order
   retained.

## Paper account

1. Opened Paper trading and entered an AAPL market buy for quantity 1.
2. Enabled Allow fills outside regular hours for this isolated test.
3. Submitted the simulated order. Order history showed filled outside
   hours at 337.86 and Positions showed long 1.
4. Confirmed the feed was marked with delayed Yahoo quotes.

No broker connection or real trade was used. Regular-hours execution,
other order types, rejection handling and account reset were not
tested. Browser page-error listeners reported no errors during the
replay workflow.
