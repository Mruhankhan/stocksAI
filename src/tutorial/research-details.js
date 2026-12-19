// Additional lessons on individual controls in the strategy and replay workflows.
const lesson = (target, title, what, why, how, look) => ({ target, title, what, why, how, look });
const additions = {
  'research-strategy': {
    'Read the entry rules': [
      lesson('[data-operand^="rules."]', 'Choose an operand', 'Each side of a rule can be a price, indicator or number.', 'A rule compares two quantities on a closed candle.', 'Open an Operand menu. SMA averages prices equally, while EMA weights recent prices more heavily.', 'The adjacent Period field appears for an average. A 50-bar SMA uses 50 candles.'),
      lesson('[data-path$=".period"]', 'Indicator periods', 'Period is the number of candles used by a study.', 'The same period spans different time on daily and hourly charts.', 'Read the Period beside an indicator. Change it only if you want a different rule.', 'A shorter average usually reacts faster. A 21-day EMA needs more history than a 9-day EMA.'),
      lesson('[data-path$=".op"]', 'Compare the two sides', 'The operator tests whether the left operand is above, below or crossing the right operand.', 'A crossing requires a change between consecutive candles. Being above can remain true for many candles.', 'Open the comparison menu. For an example, choose crosses above between a fast and slow average.', 'A crossing occurs when the fast average moves from at or below the slow average to above it.'),
      lesson('[data-logic]', 'Combine conditions', 'All uses AND so every row must be true. Any uses OR so one true row is enough.', 'A second filter can reduce signals.', 'Use All or Any in the group header. For a trend plus momentum filter, choose All.', 'An RSI 14 above 50 means recent gains outweigh losses on the indicator scale. It does not guarantee a rise.')
    ],
    'Add a condition': [
      lesson('[data-remove]', 'Remove a condition', 'The × beside a row removes that condition from its group.', 'Removing a duplicate keeps the rule readable and avoids unintended signals.', 'Find the row you want to remove and select its ×. Check the remaining All or Any group.', 'The row disappears and validation updates. An entry group needs a valid condition.')
    ],
    'Set the test window': [
      lesson('[data-path="end"]', 'Choose the end date', 'End bounds the last date considered for the test.', 'A fixed end makes repeated experiments easier to compare.', 'Enter an end date after Start, or clear it to use the latest available bar.', 'Available provider history may be shorter than the requested range.'),
      lesson('[data-path="direction"]', 'Choose trade direction', 'Long means buying before selling. Short means selling short and buying back later in the simulation.', 'A short can lose when price rises, so direction changes the risk profile.', 'Choose Long only, Short only or Long and short. Inspect the rule groups shown for that choice.', 'Only the groups for the selected direction are shown.'),
      lesson('[data-path="benchmark"]', 'Set a comparison', 'The benchmark is a buy-and-hold reference ticker.', 'It helps distinguish strategy returns from a broad market move.', 'Enter SPY for a broad US equity reference, or clear the field to use the traded symbol.', 'Benchmark statistics need overlapping history. A missing benchmark is reported.')
    ],
    'Choose position sizing': [
      lesson('[data-path="capital.initial"]', 'Starting capital', 'Capital is the simulated account balance at the start.', 'It sets the scale of position sizes and dollar results.', 'Enter a starting balance such as 100000. Check the sizing mode before changing risk.', 'With 1% risk and $100,000 equity, the intended risk budget is $1,000.'),
      lesson('[data-path="sizing.value"]', 'Risk per trade', 'In risk-percent mode, size is based on equity, the risk percentage and the stop distance.', 'A wider stop requires fewer shares for the same risk budget.', 'Read the value beside Sizing. With $1,000 risk and a $2 stop distance, the rough size is 500 shares before buying-power limits.', 'Risk sizing needs a stop. Equity-percent and fixed-amount modes use different sizing rules.'),
      lesson('[data-path="risk.maxPositions"]', 'Maximum positions', 'This limits concurrent entries in the simulation.', 'Allowing more entries can increase total exposure.', 'Keep 1 for a single position. Increase it only if you intend to permit adding on later signals.', 'The setting is a cap, and does not force extra entries.')
    ],
    'Set a protective stop': [
      lesson('[data-path="risk.takeProfitPct"]', 'Take-profit', 'A take-profit sets a favorable exit level as a percentage of entry.', 'It can close a winning position before a signal exit.', 'For a hypothetical $100 long entry, 4% puts the target at $104. Enter 0 to disable it.', 'Simulated fills depend on the candle and gap rules.'),
      lesson('[data-path="risk.trailingStopPct"]', 'Trailing stop', 'A trailing stop follows favorable movement using completed candles.', 'It can protect some gains as a position moves in your favor.', 'Enter a percentage or 0 to turn it off. Compare it with the fixed stop above.', 'A 2% trailing stop after a completed high of $110 is approximately $107.80 for a long.')
    ],
    'Model execution costs': [
      lesson('[data-path="costs.commissionBps"]', 'Commission and spread', 'Commission is a modeled fee. Spread is the difference between buy and sell quotes.', 'Repeated trades accumulate costs that can erase small gains.', 'Review Commission, Per order, Slippage and Spread. A basis point is 0.01%, so 10 bps is 0.1%.', 'The engine charges modeled costs to fills. Compare net results after changing assumptions.'),
      lesson('[data-path="execution.fill"]', 'Choose fill timing', 'Fill at controls when a signal becomes a simulated fill.', 'The next open avoids assuming you could trade at a close already observed.', 'Choose Next candle open for a signal evaluated at the prior close. Review the warning for Signal close.', 'A gap between close and next open can change the entry price.')
    ],
    'Save for later': [
      lesson('#bt-lib-save-as', 'Save a separate copy', 'Save copy creates a separate library entry for the current setup.', 'It preserves the baseline when you experiment with new settings.', 'Use Save to update a saved setup. Use Save copy when you want another version. Run backtest calculates results without being a substitute for saving.', 'Check the library for the separate entry and its symbol and interval.')
    ]
  },
  'research-replay': {
    'Prepare replay': [
      lesson('#rp-start-date', 'Choose the replay date', 'Start date sets the first visible portion of the loaded history.', 'Starting in the middle lets you practice without seeing later candles.', 'Choose a date inside the available range. The date picker limits the selection to the loaded candles.', 'After starting, the chart stops at the replay cursor.'),
      lesson('#rp-capital', 'Set starting cash', 'Starting cash is the initial balance of the simulated replay account.', 'It determines buying power and the scale of gains or losses.', 'Enter a balance such as 10000 before starting. This does not move real money.', 'The account panel begins with simulated cash and equity.'),
      lesson('#rp-shorts', 'Allow short selling', 'This setting permits simulated short positions.', 'A short benefits from a falling price and loses when price rises.', 'Leave the box clear for long-only practice, or enable it to allow sell-short orders.', 'The replay book applies this permission when checking orders.'),
      lesson('#rp-start', 'Start the session', 'Start replay initializes the account and cursor using the active symbol and interval.', 'You can then advance without seeing future prices.', 'Review the date and cash, then select Start replay. If setup says no candles, load a supported symbol in the header first.', 'The playback bar, chart, account and order ticket become available.')
    ],
    'Control playback': [
      lesson('#rp-speed', 'Playback speed', 'Speed controls how quickly Play reveals candles.', 'Slow playback gives you time to inspect each bar.', 'Select a speed, press Play, then Pause. Use the next-candle button for one bar at a time.', 'The position counter and chart advance. Step back is restricted when orders have occurred.'),
      lesson('#rp-pause-fill', 'Pause on fills', 'This option pauses playback when a simulated order fills.', 'It helps you inspect the fill before more history is revealed.', 'Leave Pause on fills checked, or change it before playing. Restart resets the replay; forward ten bars processes intervening fills.', 'The chart stops on a fill when the option is enabled.')
    ],
    'Place a practice order': [
      lesson('#rp-ticket', 'Strategy settings during replay', 'Replay uses the active strategy’s symbol, interval, chart overlays and execution costs. The ticket places manual orders.', 'This lets you practice decisions against the same market context.', 'Read the overlays and enter your own quantity in the ticket. Strategy risk sizing does not automatically place an order for you.', 'The replay book checks cash and short permissions. Slippage and spread come from the active strategy costs.'),
      lesson('#rp-ticket [name="type"]', 'Choose an order type', 'Market orders seek the next open. Limit and stop orders wait for their price conditions from the next candle onward.', 'Order type changes when a fill can occur.', 'Select a type and fill any visible limit or stop price fields. Enter a positive quantity, then select Place order if you want to practice.', 'A working order can remain pending. A market order uses the next candle’s open with modeled costs.'),
      lesson('#rp-account', 'Read the account', 'The account shows cash, equity and any current position.', 'A position changes in value as the cursor advances.', 'After placing an order, advance one candle and compare the account with Orders. Check the quantity and average entry price.', 'An open long gains as price rises. A short has the opposite price exposure.')
    ],
    'Save and resume': [
      lesson('#rp-saved', 'Resume a saved session', 'Saved sessions list the market, start, cursor and equity.', 'Resuming preserves the recorded book and journal.', 'Select Save session during replay. End replay when ready, then select Resume in Saved replay sessions. Delete removes a saved session.', 'Candles are reloaded from the provider, so resumption requires available history.')
    ]
  }
};
export function expandResearch(tours) {
  return tours.map(tour => {
    const inserts = additions[tour.id];
    if (!inserts) return tour;
    return { ...tour, steps: tour.steps.flatMap(step => {
      const intro = tour.id === 'research-replay' && step.title === 'Prepare replay'
        ? { ...step, how: 'Review Start date, Starting cash and Allow short selling in the next steps before selecting Start replay.' }
        : step;
      return [intro, ...(inserts[step.title] || [])];
    }) };
  });
}
