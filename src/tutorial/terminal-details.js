const L = (target, title, what, why, how, look) => ({ target, title, what, why, how, look });
export function expandTerminal(tours) {
  return tours.map(tour => {
    if (tour.id === 'watchlist') {
      const steps = [...tour.steps];
      const index = steps.findIndex(s => s.title === 'Open a saved symbol');
      if (index >= 0) steps.splice(index + 1, 0, L('#watchlist', 'Remove a saved symbol',
        'Each row has a Remove control that deletes the ticker from the local watchlist.',
        'Removing a ticker keeps the list focused on the symbols you follow.',
        'Find a row you no longer need and select its remove button. Selecting the row itself opens its chart.',
        'The row disappears and the saved list changes. Other symbols remain.'));
      const alert = steps.findIndex(s => s.title === 'Set a price threshold');
      if (alert >= 0) steps.splice(alert + 1, 0, L('#alert-condition', 'Choose the alert direction',
        'Above triggers when the incoming price is at or above the threshold. Below triggers at or below it.',
        'The direction determines which price movement you are watching.',
        'For a hypothetical $100 stock, choose Above and enter $105 to watch for a rise. Select the bell to save.',
        'An already-met condition can trigger immediately. Alerts are stored locally and checked while the terminal receives quotes.'));
      return { ...tour, steps };
    }
    if (tour.id === 'terminal') {
      const steps = [...tour.steps];
      const index = steps.findIndex(s => s.target === '#chart-stage');
      if (index >= 0) steps.splice(index, 0, L('#data-window', 'Read a candle',
        'A candle summarizes the open, high, low and close for one interval. The data window follows your pointer.',
        'A candle’s range shows how far price moved during that interval.',
        'Move the pointer over two candles. Compare their open and close values and the high and low.',
        'A close above the open is an up candle. A 1h candle covers an hour, while 1D covers a trading day.'));
      steps.push(L('#shell-feed', 'Check data freshness',
        'The provider badge identifies the source and freshness of the loaded candles.',
        'Delayed or cached data can differ from the latest market price.',
        'Read the badge and status before interpreting the chart. If loading fails, use Try again in the chart error panel.',
        'An unavailable feed leaves the chart empty. Provider labels describe the data actually returned.'));
      return { ...tour, steps };
    }
    return tour;
  });
}
