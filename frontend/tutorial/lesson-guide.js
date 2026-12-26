export const categories = [
  ['Getting Started', ['beginner','navigation','workspace','terminal-shortcuts','home-research']],
  ['Terminal & Charts', ['terminal','charts','terminal-studies','terminal-drawings']],
  ['Market Intelligence', ['watchlist','terminal-context']],
  ['Backtesting & Analytics', ['research-strategy','research-explorer','research-backtest','research-replay','research-analytics','research-risk','research-optimize','research-paper','advanced']],
  ['Portfolio & Maritime', ['portfolio-basics','maritime-basics']]
];

const instructions = {
  'Workspace navigation': 'Find the highlighted workspace in the navigation bar.',
  'Find a ticker': 'Open Search and select a ticker to load it in the chart.',
  'Save a symbol': 'Type a new ticker in Add ticker and press Enter.',
  'Add a ticker': 'Type a new ticker in Add ticker and press Enter.',
  'Remove a saved symbol': 'Select × beside a symbol you want to remove from your watchlist.',
  'Set a price threshold': 'Enter the price you want to monitor.',
  'Choose the alert direction': 'Choose Above or Below for this alert.',
  'Choose an interval': 'Select a different candle interval.',
  'Compare another symbol': 'Enter a second symbol and select Add.',
  'Annotate the chart': 'Choose Trend line and mark two points on the chart.',
  'Inspect price action': 'Drag the chart sideways to see earlier candles.',
  'Check data freshness': 'Check the source label for a delay before reading the quote.',
  'Market intelligence sources': 'Check which source is selected for this analysis.',
  'Replay historical candles': 'Press Replay to view earlier candles.',
  'Search the command palette': 'Open Search to find a symbol or workspace.',
  'Command palette': 'Open Search to find a symbol or workspace.',
  'Return to Tutorials': 'Use the book icon to resume a tutorial whenever you like.',
  'Keyboard shortcuts': 'Press ? to see available keyboard shortcuts.',
  'From a chart to a strategy test': 'Find Backtest in the navigation bar.',
  'Choose a holding': 'Enter a symbol in the holding field.',
  'Portfolio research': 'Find the symbol field for the first holding.',
  'Choose a starting point': 'Select a preset to view its rules.',
  'Choose a range': 'Choose a history range above the chart.',
  'Run the current strategy': 'Select Run backtest to start the simulation.',
  'Start the session': 'Select Start replay when the date and starting balance look right.',
  'Control playback': 'Select Next candle to reveal one more bar.',
  'Playback speed': 'Choose a replay speed.',
  'Save and resume': 'Save your replay so you can return to it later.',
  'Read the underwater curve': 'Find the lowest point on the drawdown curve.',
  'Run walk-forward validation': 'Find the control for the number of validation windows.',
  'Change example parameters': 'Change one setting in the example.',
  'Test the active rules': 'Select Run backtest to simulate the current rules.',
  'Review risk before optimizing': 'Open Risk to see drawdowns from the last test.',
  'Set the test window': 'Choose the first date in the test window.',
  'Add a condition': 'Select Add condition to insert a rule.',
  'Choose position sizing': 'Select a sizing mode.',
  'Run and inspect': 'Select Run backtest to start a historical simulation.',
  'Inspect account settings': 'Review the account settings. Resetting clears the simulated balance and history.',
  'Prepare an order': 'Find the order type selector in the simulated ticket.',
  'Validate parameter choices': 'Find the settings for testing on unseen data.',
  'Inspect a vessel': 'Select a live vessel marker. Demo markers cannot be selected.',
  'Read a live vessel card': 'Find the vessel’s speed in knots.',
  'Clear drawings': 'Find Clear drawings. Only use it if you want to remove your annotations.'
};

export function lessonPrompt(step){
  return instructions[step.title] || step.how.split(/(?<=\.)\s+(?=[A-Z])/)[0];
}

export function caution(tour,step){
  if(['research-replay','research-paper'].includes(tour.id)) return 'Simulation only. No live orders.';
  if(tour.id==='home-research') return 'Illustrative data only.';
  if(step.target==='#op-apply') return 'Applying a candidate changes the active strategy.';
  if(step.target==='#bt-lib-save') return 'Saving can replace the current strategy.';
  if(step.target==='#bt-res-headline') return 'Historical results do not predict future returns.';
  if(step.target==='#demo-toggle') return 'Demo positions are simulated.';
  if(step.target==='#orderflow-panel') return 'Estimates from candles, not exchange order data.';
  return '';
}
