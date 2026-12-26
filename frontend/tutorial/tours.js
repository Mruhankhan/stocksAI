import terminal from '../../docs/education/terminal.json';
import research from '../../docs/education/backtesting.json';
import workspaces from '../../docs/education/portfolio-maritime-home.json';
import { expandResearch } from './research-details.js';
import { expandWorkspaces } from './workspace-details.js';
import { expandTerminal } from './terminal-details.js';

const lesson = (target, title, what, why, how, look, extra = {}) => ({ target, title, what, why, how, look, ...extra });
const navigation = {
  id: 'navigation', name: 'Find your way around', routes: ['terminal'], steps: [
    lesson('.au-nav', 'Workspace navigation', 'The navigation bar links your workspaces.', 'The gold highlight marks your current view.', 'Find the highlighted workspace in the navigation bar.', 'Use Workspace to open the floating island.'),
    lesson('[data-shell-command]', 'Search the command palette', 'Command opens a searchable list of symbols, workspaces and available actions.', 'It saves time when you know the action or ticker but not its location.', 'Select Command or press Ctrl/Command + K. Type a ticker or action. Use the arrow keys to move through results and Enter to run the highlighted result, or select it with the pointer. Escape closes the palette.', 'Results change as you type. A workspace result navigates there, while a supported tool result opens its panel.'),
    lesson('[data-shell-help]', 'Keyboard shortcuts', 'Shortcuts lists keyboard commands for the current workspace.', 'Keyboard navigation can speed up repeated tasks.', 'Open Shortcuts or press ?. Use G then T, B, P, M or H to navigate where supported.', 'The shortcut reference shows the available keys.'),
    lesson('[data-tour-help]', 'Return to Tutorials', 'Tutorials opens the learning panel on the right side of every workspace.', 'You can revisit a specific workflow whenever you need it.', 'Select Tutorials at the upper right, then choose a lesson. Expand a category to see its tutorials.', 'The panel lists relevant lessons and any saved progress. Close it with the × button or Escape.')
  ]
};
const all = [...expandTerminal(terminal), ...expandResearch(research), ...expandWorkspaces(workspaces), navigation];
const pick = (id, index, route) => {
  const tour = all.find(t => t.id === id);
  return tour?.steps[index] ? { ...tour.steps[index], route, tab: tour.tab } : null;
};
const beginner = {
  id: 'beginner', name: 'StocksAI essentials', routes: ['terminal'], steps: [
    navigation.steps[0],
    pick('terminal', 1, 'terminal'),
    pick('charts', 0, 'terminal'),
    pick('watchlist', 0, 'terminal'),
    lesson('#backtest-toggle', 'From a chart to a strategy test', 'Backtest opens the research workspace with the current symbol.', 'A historical test lets you examine a rule before considering a trade.', 'Select Backtest when you are ready to configure a strategy. The Strategy lesson is available under Tutorials in the Terminal.', 'The Backtesting workspace contains Strategy, Explorer, Backtest and the other research tabs.'),
    lesson('#alloc-symbol', 'Portfolio research', 'Portfolio combines several holdings using relative weights.', 'A portfolio report shows how holdings move together.', 'Enter a ticker and weight, select Add, then choose Build report after reviewing the allocation.', 'The report needs available daily history. Its risk and correlation panels update after a successful run.', { route: 'portfolio' })
  ].filter(Boolean)
};
const advanced = {
  id: 'advanced', name: 'Quantitative research path', routes: ['backtest'], steps: [
    pick('research-strategy', 0, 'backtest'),
    pick('research-strategy', 1, 'backtest'),
    pick('research-strategy', 2, 'backtest'),
    lesson('#bt-run', 'Test the active rules', 'Run backtest evaluates the current strategy on historical candles.', 'A test reveals the trade sequence implied by your rules and assumptions.', 'Review the market, costs and sizing, then select Run backtest. Open Backtest to inspect the result.', 'Check the run status and data coverage before interpreting performance.', { tab: 'strategy' }),
    lesson('#tab-risk', 'Review risk before optimizing', 'Risk shows losses from peak equity and the exposure taken during a test.', 'A high return can hide a deep drawdown.', 'Open Risk after a successful backtest, then compare the underwater curve and exposure.', 'The risk panel needs a completed run. Continue to Optimize for validation.', { tab: 'strategy' }),
    lesson('#tab-optimize', 'Validate parameter choices', 'Optimize compares parameter combinations and can test them on unseen windows.', 'A winning historical combination can be overfit.', 'Open Optimize and choose a bounded range. Reserve a test share or use walk-forward.', 'Compare unseen results before applying a candidate.', { tab: 'strategy' })
  ].filter(Boolean)
};
const workspace = {
  id:'workspace', name:'Arrange your workspace', routes:['terminal'], steps:[
    {target:'.workspace-island',title:'Open the island',how:'Select the island logo to show your panel shortcuts.',what:'The island holds panels you can add to the workspace.',action:{event:'click',selector:'.island-toggle',kind:'expand'}},
    {target:'.workspace-island',title:'Minimize the island',how:'Select the logo again to tuck the shortcuts away.',what:'You can reopen the island from Workspace or with Alt+I.',action:{event:'click',selector:'.island-toggle',kind:'collapse'}},
    {target:'.au-dock',title:'Move a panel',how:'Drag a panel tab to a different highlighted slot.',what:'Use the center to group tabs or an edge to split the space.',action:{event:'workspace-panel-moved',kind:'dock'}}
  ]
};
export const tours = [...all, beginner, advanced, workspace];
