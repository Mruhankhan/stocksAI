import { readFile, writeFile } from 'node:fs/promises';
import { expandResearch } from '../../frontend/tutorial/research-details.js';
import { expandWorkspaces } from '../../frontend/tutorial/workspace-details.js';
import { expandTerminal } from '../../frontend/tutorial/terminal-details.js';
const read = async name => JSON.parse(await readFile(new URL('../../docs/education/' + name + '.json', import.meta.url), 'utf8'));
const tours = [
  ...expandTerminal(await read('terminal')),
  ...expandResearch(await read('backtesting')),
  ...expandWorkspaces(await read('portfolio-maritime-home'))
];
const cell = s => String(s).replaceAll('|', '\\|').replaceAll('`', '');
let text = '# Tutorial target inventory\n\nGenerated with `node scripts/qa/education-inventory.mjs`. Each row maps a taught control or pane to its live selector. The lesson text is in the corresponding JSON and the supplemental lesson modules in `frontend/tutorial/`. Data-dependent controls use an explicit unavailable message when their prerequisites are missing.\n\n';
text += 'Navigation, beginner and advanced paths are defined in `frontend/tutorial/tours.js`. They reuse workspace lessons and explain the rail, command palette and shortcuts.\n\n';
text += '## Shared shell and learning controls\n\n| Pane or control | Selector | Teaching coverage |\n| --- | --- | --- |\n';
for (const [name, selector, coverage] of [
  ['Workspace rail and links', '#shell-rail', 'Find your way around · Workspace navigation'],
  ['Rail expansion', '#shell-rail-toggle', 'Find your way around · Workspace navigation'],
  ['Mobile navigation drawer', '#shell-menu-button', 'Find your way around · Workspace navigation'],
  ['Command trigger', '[data-shell-command]', 'Find your way around · Search the command palette'],
  ['Command search and results', '#shell-command-input, #shell-command-list', 'Find your way around · Search the command palette'],
  ['Shortcut reference', '[data-shell-help], .shell-help-dialog', 'Find your way around · Keyboard shortcuts'],
  ['Tutorials panel and workflow list', '[data-tour-help], .tour-menu', 'Find your way around · Return to Tutorials'],
  ['Resume and other tutorials', '.tour-menu', 'Find your way around · Return to Tutorials'],
  ['Onboarding choices', '.tour-welcome', 'StocksAI essentials and Quantitative research path'],
  ['Spotlight navigation', '.stocks-tour-popover, .tour-fallback', 'Every workflow · Back, Next, Exit and Finish'],
  ['Connection, feed and market status', '#shell-connection, #shell-feed, #shell-market, #shell-freshness', 'Terminal · Provider status']
]) text += `| ${cell(name)} | \`${cell(selector)}\` | ${cell(coverage)} |\n`;
text += '\n';
for (const tour of tours) {
  text += '## ' + tour.name + '\n\nRoute: ' + tour.routes.join(', ') + (tour.tab ? ' · tab ' + tour.tab : '') + '\n\n';
  text += '| Lesson | Target |\n| --- | --- |\n';
  for (const step of tour.steps) text += '| ' + cell(step.title) + ' | `' + cell(step.target) + '` |\n';
  text += '\n';
}
await writeFile(new URL('../../docs/education/target-inventory.md', import.meta.url), text);
console.log('Wrote target inventory for ' + tours.length + ' workspace tours and ' + tours.reduce((n,t) => n+t.steps.length,0) + ' lessons.');
