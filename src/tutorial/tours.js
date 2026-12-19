const step = (target, title, description, extra = {}) => ({ target, title, description, ...extra });
export const tours = [
  { id: 'navigation', name: 'Workspace navigation', routes: ['terminal'], steps: [
    step('#shell-rail', 'Workspace rail', 'Move between Terminal, Portfolio, Maritime and Research home. Expand the rail to see labels.'),
    step('[data-shell-command]', 'Command palette', 'Find workspace actions and destinations with Ctrl or Command + K.'),
    step('[data-shell-help]', 'Keyboard shortcuts', 'Open the shortcut reference for navigation and chart controls.') ] },
  { id: 'home-research', name: 'Research home', routes: ['home'], steps: [
    step('#workbench-title', 'Research workbench', 'The home page introduces research with an illustrative EMA crossover example.'),
    step('[data-tour="home-research-form"]', 'Adjust the example', 'Change the example parameters and run the illustrative backtest.', { event: 'submit' }) ] },
  { id: 'beginner', name: 'StocksAI essentials', routes: ['terminal'], steps: [
    step('#shell-rail', 'Explore workspaces', 'Use the navigation rail to move between the terminal, portfolio and maritime research.'),
    step('#search-form', 'Find a symbol', 'Search for a ticker to load its market chart.', { event: 'submit' }),
    step('#chart-stage', 'Read the chart', 'Inspect price action and use the chart controls to explore the loaded candles.'),
    step('#watchlist-add-form', 'Build a watchlist', 'Add a ticker to keep it close at hand.', { event: 'submit' }),
    step('#alloc-symbol', 'Portfolio research', 'Start a portfolio by entering an asset, then set its weight and build a report.', { route: 'portfolio' }) ] },
  { id: 'advanced', name: 'Quantitative research', routes: ['backtest'], steps: [
    step('#bt-tabs', 'Research workspaces', 'Move between strategy design, simulation, risk and optimization.'),
    step('#bt-symbol-form', 'Choose a market', 'Set the symbol for your research.', { event: 'submit' }),
    step('#bt-run', 'Run a simulation', 'Run the strategy against available historical candles.') ] },
  { id: 'terminal', name: 'Terminal tour', routes: ['terminal'], steps: [
    step('#search-form', 'Symbol search', 'Load a ticker into the terminal.', { event: 'submit' }),
    step('#market-overview', 'Market overview', 'Review the current symbol and its market context.'),
    step('#chart-stage', 'Price chart', 'Inspect candles and price movement for the selected interval.'),
    step('#indicator-menu-toggle', 'Indicators', 'Open the indicator menu to choose technical studies.', { event: 'click' }) ] },
  { id: 'charts', name: 'Charting and indicators', routes: ['terminal'], steps: [
    step('.timeframe-tabs', 'Timeframes', 'Change the candle interval to inspect different horizons.'),
    step('#indicator-menu-toggle', 'Technical studies', 'Open the menu to choose indicators.', { event: 'click' }),
    step('#compare-form', 'Compare symbols', 'Compare another ticker with the current chart.') ] },
  { id: 'technical', name: 'Technical analysis', routes: ['terminal'], steps: [
    step('#indicator-menu-toggle', 'Technical studies', 'Open Indicators to see the studies available for the chart.', { event: 'click' }),
    step('#ema9-toggle', 'Short-term trend', 'Toggle EMA 9 to compare short-term price movement with the other studies.', { event: 'change' }),
    step('#levels-toggle', 'Support and resistance', 'Use the Levels checkbox to show calculated support and resistance on the chart.') ] },
  { id: 'watchlist', name: 'Watchlists and alerts', routes: ['terminal'], steps: [
    step('#watchlist-add-form', 'Add a symbol', 'Enter a ticker and submit to add it to your watchlist.', { event: 'submit' }),
    step('#alert-form', 'Set an alert', 'Choose a condition and price to save a local alert.', { event: 'submit' }) ] },
  ...[
    ['strategy','Strategy builder','#bt-rules-title','Define rules','Combine conditions to describe entries and exits.'],
    ['explorer','Strategy explorer','#ex-inspect-form','Inspect history','Choose a date to inspect historical candles.'],
    ['backtest','Backtest results','#bt-run','Run a backtest','Run the configured strategy on historical data.'],
    ['replay','Historical replay','#panel-replay','Replay history','Choose a start point to advance through historical candles once data is loaded.'],
    ['analytics','Performance analytics','#panel-analytics','Review performance','Analytics uses the results of a completed backtest.'],
    ['risk','Risk management','#panel-risk','Review risk','Inspect exposure and drawdown after a run.'],
    ['optimize','Optimization','#op-form','Optimize parameters','Compare parameter combinations using historical data.'],
    ['paper','Paper trading','#pp-ticket','Practice orders','Use the simulated order ticket to practice without a broker.']
  ].map(([tab,name,target,title,description]) => ({ id: `research-${tab}`, name, routes: ['backtest'], tab, steps: [
    step(`#tab-${tab}`, name, `Select ${name} to open this research workspace.`, { openTab: tab }),
    step(target, title, description),
    ...(tab === 'strategy' ? [step('[data-add="longEntry"]', 'Add a condition', 'Add a long-entry condition, then edit its operands and comparison.', { event: 'click' })] : []),
    ...(tab === 'optimize' ? [step('#op-go', 'Run optimization', 'Run the parameter search when historical data is available.')] : []) ] })),
  { id: 'portfolio', name: 'Portfolio research', routes: ['portfolio'], steps: [
    step('#alloc-symbol', 'Choose an asset', 'Enter a ticker for the allocation.'),
    step('#alloc-weight', 'Set a weight', 'Change the weight to adjust the asset allocation.', { event: 'change' }),
    step('#portfolio-run', 'Build a report', 'Calculate portfolio performance using available historical data.'),
    step('#risk-heading', 'Review risk', 'Inspect risk measures after building a report.') ] },
  { id: 'maritime', name: 'Maritime research', routes: ['maritime'], steps: [
    step('#demo-toggle', 'Explore demo data', 'Toggle simulated vessel data when live AIS is unavailable.'),
    step('#world-map', 'Inspect vessel positions', 'Select a vessel on the map to inspect its details.'),
    step('#map-note', 'Map reference', 'The map is an equirectangular reference chart. Select a vessel when positions are available to inspect its details.') ] }
];
