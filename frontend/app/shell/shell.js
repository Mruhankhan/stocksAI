// Global application shell for StocksAI.
// Owns: navigation rail, command palette, keyboard map, status bar, panel state and
// the resizable watchlist column. It does not own charting, data, analytics or
// backtesting logic; it only frames the existing workspace.
import { actions, mountNavigation } from './aureon.js';
import { brandMark, icon } from '#components/icons.js';
import { searchSymbols } from '#services/market-data.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = isMac ? '⌘' : 'Ctrl';
const RAIL_STORAGE = 'stocksai.shell.railExpanded';
const PANEL_STORAGE = 'stocksai.shell.panelWidth';

const WORKSPACES = [
  { key: 'terminal', label: 'Terminal', detail: 'Charting and execution context', href: '/terminal.html', icon: 'chart', hint: 'G T' },
  { key: 'backtest', label: 'Backtesting', detail: 'Strategy research and replay', href: '/backtest.html', icon: 'replay', hint: 'G B' },
  { key: 'paper', label: 'Paper trading', detail: 'Simulated account on delayed quotes', href: '/paper.html', icon: 'paper', hint: 'G S' },
  { key: 'portfolio', label: 'Portfolio', detail: 'Allocation, correlation and risk', href: '/portfolio.html', icon: 'portfolio', hint: 'G P' },
  { key: 'maritime', label: 'Maritime', detail: 'AIS, ports and freight context', href: '/maritime.html', icon: 'globe', hint: 'G M' },
];

const TOOLS = [
  { key: 'watchlist', label: 'Watchlist', icon: 'list' },
  { key: 'backtest', label: 'Strategy backtest', icon: 'replay' },
  { key: 'ai', label: 'Market intelligence', icon: 'spark' },
  { key: 'orderflow', label: 'Order flow', icon: 'chart' },
  { key: 'levels', label: 'Levels & timeframes', icon: 'layers' },
];

const ACTION_SELECTORS = {
  watchlist: ['#watchlist-panel'],
  backtest: ['#backtest-toggle'],
  ai: ['#ai-analysis', '#ai-panel-toggle'],
  orderflow: ['#orderflow-panel', '#orderflow-panel-toggle'],
  levels: ['#levels-panel', '#levels-panel-toggle'],
};

const SYMBOL_STOPWORDS = new Set([
  'watch', 'chart', 'order', 'level', 'levels', 'back', 'home', 'market', 'portfolio',
  'maritime', 'terminal', 'command', 'help', 'search', 'symbol', 'workspace', 'panel',
]);

function inferWorkspace() {
  const file = location.pathname.split('/').pop() || 'index.html';
  if (file.startsWith('paper')) return 'paper';
  if (file.startsWith('backtest')) return 'backtest';
  if (file.startsWith('portfolio')) return 'portfolio';
  if (file.startsWith('maritime')) return 'maritime';
  if (file.startsWith('terminal')) return 'terminal';
  return 'home';
}

function isTyping(target) {
  return Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));
}

function canRunAction(action) {
  return (ACTION_SELECTORS[action] || []).every(selector => Boolean($(selector)));
}

function railRoute(route, active) {
  const isActive = route.key === active;
  return `<a class="shell-rail-item${isActive ? ' is-active' : ''}" href="${route.href}" data-tip="${route.label}" aria-label="${route.label}"${isActive ? ' aria-current="page"' : ''}>
    <span class="shell-rail-icon">${icon(route.icon, 18)}</span>
    <span class="shell-rail-label">${route.label}</span>
    <kbd class="shell-rail-hint">${route.hint}</kbd>
  </a>`;
}

function railTool(tool) {
  return `<button class="shell-rail-item" type="button" data-shell-action="${tool.key}" data-tip="${tool.label}" aria-label="${tool.label}" aria-pressed="false">
    <span class="shell-rail-icon">${icon(tool.icon, 18)}</span>
    <span class="shell-rail-label">${tool.label}</span>
  </button>`;
}

function shellRailMarkup(active) {
  const tools = TOOLS.filter(tool => canRunAction(tool.key));
  return `
    <div class="shell-rail-head">
      <a class="shell-brand" href="/" aria-label="StocksAI research home">
        <span class="shell-brand-mark">${brandMark()}</span>
        <span class="shell-brand-copy"><strong>stocks<span>AI</span></strong><small>Institutional terminal</small></span>
      </a>
    </div>
    <nav class="shell-rail-nav" aria-label="Global navigation">
      <div class="shell-rail-group">
        <span class="shell-rail-group-label">Workspaces</span>
        ${WORKSPACES.map(route => railRoute(route, active)).join('')}
      </div>
      ${tools.length ? `<div class="shell-rail-group" id="shell-tools-group">
        <span class="shell-rail-group-label">Terminal</span>
        ${tools.map(railTool).join('')}
      </div>` : ''}
    </nav>
    <div class="shell-rail-foot">
      <button class="shell-rail-item" type="button" data-shell-command data-tour="command-palette" data-tip="Command palette" aria-label="Open command palette">
        <span class="shell-rail-icon">${icon('command', 18)}</span>
        <span class="shell-rail-label">Command</span>
        <kbd class="shell-kbd">${MOD} K</kbd>
      </button>
      <button class="shell-rail-item" type="button" data-shell-help data-tour="keyboard-shortcuts" data-tip="Keyboard shortcuts" aria-label="Keyboard shortcuts">
        <span class="shell-rail-icon">${icon('keyboard', 18)}</span>
        <span class="shell-rail-label">Shortcuts</span>
        <kbd class="shell-kbd">?</kbd>
      </button>
      <button class="shell-rail-item shell-rail-toggle" id="shell-rail-toggle" type="button" aria-label="Expand navigation" aria-expanded="false">
        <span class="shell-rail-icon" id="shell-rail-toggle-icon">${icon('chevronRight', 18)}</span>
        <span class="shell-rail-label">Expand rail</span>
      </button>
    </div>`;
}

function statusMarkup() {
  return `
    <div class="shell-status-group shell-status-left">
      <span class="shell-status-item shell-connection" id="shell-connection" data-state="connecting"><i aria-hidden="true"></i><span>Connecting</span></span>
      <span class="shell-status-sep" aria-hidden="true"></span>
      <span class="shell-status-item" id="shell-feed" title="Provider feed status">Feed · —</span>
      <span class="shell-status-sep" aria-hidden="true"></span>
      <span class="shell-status-item" id="shell-market" data-state="closed" title="US equity market session">Market —</span>
    </div>
    <div class="shell-status-group shell-status-center">
      <span class="shell-status-item" id="shell-freshness" title="Time since the last quote update">Updated —</span>
      <span class="shell-status-sep" aria-hidden="true"></span>
      <span class="shell-status-item" id="shell-clock" title="Market time, America/New_York">— ET</span>
    </div>
    <div class="shell-status-group shell-status-right">
      <button type="button" data-desk="workspace" id="desk-layout">Workspaces</button>
      <span class="shell-status-sep" aria-hidden="true"></span>
      <span class="shell-status-item" id="desk-link">${navigator.hardwareConcurrency ? navigator.hardwareConcurrency+' logical cores' : ''}</span>
      <span class="shell-status-sep" aria-hidden="true"></span>
      <span class="shell-status-item" id="shell-version">v1.0.0</span>
    </div>`;
}

function commandMarkup() {
  return `
    <section class="shell-command-dialog" role="dialog" aria-modal="true" aria-labelledby="shell-command-title">
      <h2 class="visually-hidden" id="shell-command-title">Command palette</h2>
      <div class="shell-command-search">
        ${icon('search', 18)}
        <input id="shell-command-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="shell-command-list" aria-label="Search symbols, workspaces and actions" placeholder="Search symbols, workspaces, or actions…" autocomplete="off" spellcheck="false">
        <kbd class="shell-kbd">Esc</kbd>
      </div>
      <div class="shell-command-list" id="shell-command-list" role="listbox" aria-label="Commands"></div>
      <div class="shell-command-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
        <span><kbd>↵</kbd> Run</span>
        <span class="shell-command-scope">Symbols &amp; workspaces</span>
      </div>
    </section>`;
}

function helpMarkup() {
  return `
    <section class="shell-command-dialog shell-help-dialog" role="dialog" aria-modal="true" aria-labelledby="shell-help-title">
      <header class="shell-help-head">
        <div><span class="shell-kicker">Reference</span><h2 id="shell-help-title">Keyboard shortcuts</h2></div>
        <button class="shell-icon-button" type="button" data-shell-close-help aria-label="Close keyboard shortcuts">${icon('close', 16)}</button>
      </header>
      <dl class="shell-shortcuts">
        <div><dt><kbd>${MOD}</kbd><kbd>K</kbd></dt><dd>Open command palette</dd></div>
        <div><dt><kbd>/</kbd></dt><dd>Focus the symbol search field</dd></div>
        <div><dt><kbd>G</kbd><kbd>T</kbd></dt><dd>Go to the market terminal</dd></div>
        <div><dt><kbd>G</kbd><kbd>S</kbd></dt><dd>Go to paper trading</dd></div>
        <div><dt><kbd>G</kbd><kbd>P</kbd></dt><dd>Go to portfolio research</dd></div>
        <div><dt><kbd>G</kbd><kbd>M</kbd></dt><dd>Go to maritime research</dd></div>
        <div><dt><kbd>G</kbd><kbd>H</kbd></dt><dd>Go to the research home</dd></div>
        <div><dt><kbd>?</kbd></dt><dd>Open this reference</dd></div>
        <div><dt><kbd>Esc</kbd></dt><dd>Close the active overlay or navigation</dd></div>
      </dl>
      <div class="shell-help-note">Panel widths can be adjusted with the separator beside the watchlist, or with the arrow keys while it is focused.</div>
      <footer class="shell-command-foot"><span>stocksAI AUREON</span><span>US equities · real provider data</span></footer>
    </section>`;
}

export function mountShell({ workspace = inferWorkspace() } = {}) {
  const app = $('.terminal-app');
  if (!app || app.dataset.shellMounted === 'true') return app;
  app.dataset.shellMounted = 'true';
  app.classList.add('shell-ready');
  document.body.classList.add('shell-mounted');

  // Skip link -----------------------------------------------------------------
  const skip = document.createElement('a');
  skip.className = 'shell-skip';
  const chart = $('#price-chart', app);
  const main = $('main', app);
  if (!chart && main && !main.id) main.id = 'workspace-main';
  skip.href = chart ? '#price-chart' : `#${main?.id || 'app'}`;
  skip.textContent = chart ? 'Skip to chart' : 'Skip to workspace';
  app.prepend(skip);

  // Navigation rail -----------------------------------------------------------
  const rail = document.createElement('aside');
  rail.className = 'shell-rail';
  rail.id = 'shell-rail';
  rail.dataset.tour = 'shell-rail';
  rail.setAttribute('aria-label', 'Global navigation');
  rail.innerHTML = shellRailMarkup(workspace);
  app.insertBefore(rail, skip.nextSibling);

  const scrim = document.createElement('div');
  scrim.className = 'shell-scrim';
  scrim.id = 'shell-scrim';
  scrim.hidden = true;
  document.body.append(scrim);

  // App-bar additions ---------------------------------------------------------
  const appBar = $('.app-bar', app);
  let menuButton = null;
  let commandTrigger = null;
  if (appBar) {
    menuButton = document.createElement('button');
    menuButton.type = 'button';
    menuButton.className = 'shell-menu-button';
    menuButton.id = 'shell-menu-button';
    menuButton.setAttribute('aria-label', 'Open navigation');
    menuButton.setAttribute('aria-controls', 'shell-rail');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.innerHTML = icon('menu', 18);
    appBar.prepend(menuButton);
    const mobileTitle = document.createElement('span');
    mobileTitle.className = 'shell-mobile-title';
    mobileTitle.textContent = WORKSPACES.find(route => route.key === workspace)?.label || 'Workspace';
    appBar.append(mobileTitle);

    commandTrigger = document.createElement('button');
    commandTrigger.type = 'button';
    commandTrigger.className = 'shell-command-trigger';
    commandTrigger.id = 'shell-command-open';
    commandTrigger.setAttribute('aria-haspopup', 'dialog');
    commandTrigger.setAttribute('aria-label', 'Open command palette');
    commandTrigger.setAttribute('aria-keyshortcuts', isMac ? 'Meta+K' : 'Control+K');
    commandTrigger.innerHTML = `${icon('command', 14)}<span>Command</span><kbd class="shell-kbd">${MOD} K</kbd>`;
    const marketState = $('#market-state', appBar);
    if (marketState) appBar.insertBefore(commandTrigger, marketState);
    else appBar.append(commandTrigger);

    const backtestToggle = $('#backtest-toggle', app);
    if (backtestToggle) {
      if (!backtestToggle.getAttribute('aria-label')) backtestToggle.setAttribute('aria-label', 'Open the backtesting terminal');
      backtestToggle.setAttribute('title', 'Open the backtesting terminal for this symbol');
    }
  }

  // Status bar ----------------------------------------------------------------
  const status = document.createElement('footer');
  status.className = 'shell-status';
  status.setAttribute('aria-label', 'System and market status');
  status.innerHTML = statusMarkup();
  app.append(status);

  // Command palette -----------------------------------------------------------
  const commandOverlay = document.createElement('div');
  commandOverlay.className = 'shell-command-overlay';
  commandOverlay.id = 'shell-command';
  commandOverlay.hidden = true;
  commandOverlay.innerHTML = commandMarkup();
  document.body.append(commandOverlay);

  const helpOverlay = document.createElement('div');
  helpOverlay.className = 'shell-command-overlay shell-help-overlay';
  helpOverlay.id = 'shell-help';
  helpOverlay.hidden = true;
  helpOverlay.innerHTML = helpMarkup();
  document.body.append(helpOverlay);

  const commandInput = $('#shell-command-input', commandOverlay);
  const commandList = $('#shell-command-list', commandOverlay);
  const commandDialog = $('.shell-command-dialog', commandOverlay);
  const helpDialog = $('.shell-command-dialog', helpOverlay);

  let commandItems = [];
  let selectedIndex = 0;
  let suggestions = [];
  let suggestionTimer;
  let suggestionController;
  let lastFocus = null;
  let pendingChord = null;
  let chordTimer;

  // Commands ------------------------------------------------------------------
  const act = mountNavigation(app, workspace, WORKSPACES, rail, openCommand, openHelp);
  const commands = actions.map(([key,label,glyph]) => ({group:'Workspace actions',label,icon:glyph,run:()=>act(key)}));
  app.addEventListener('desk-commands', event => commands.push(...event.detail));
  const historyKey = 'stocksai.commands.v1';
  let recent = [], favorites = [];
  try {
    const saved = JSON.parse(localStorage.getItem(historyKey));
    if (Array.isArray(saved?.recent)) recent = saved.recent;
    if (Array.isArray(saved?.favorites)) favorites = saved.favorites;
  } catch { /* No command history */ }
  function saveHistory() {
    try { localStorage.setItem(historyKey, JSON.stringify({recent, favorites})); } catch { /* session only */ }
  }
  for (const route of WORKSPACES) {
    commands.push({
      group: 'Workspaces',
      label: `Go to ${route.label}`,
      detail: route.detail,
      icon: route.icon,
      hint: route.hint,
      keywords: route.href,
      run: () => navigate(route.href),
    });
  }
  if (canRunAction('watchlist')) commands.push({ group: 'Terminal', label: 'Toggle watchlist', detail: 'Saved locally · select a row to load its chart', icon: 'list', run: () => runAction('watchlist') });
  if (canRunAction('backtest')) commands.push({ group: 'Terminal', label: 'Open backtesting terminal', detail: 'Strategy research and replay for this symbol', icon: 'replay', run: () => runAction('backtest') });
  if (canRunAction('ai')) commands.push({ group: 'Terminal', label: 'Toggle market intelligence', detail: 'Local technical engine or configured model', icon: 'spark', run: () => runAction('ai') });
  if (canRunAction('orderflow')) commands.push({ group: 'Terminal', label: 'Toggle order flow', detail: 'Estimated buy/sell balance from OHLCV', icon: 'chart', run: () => runAction('orderflow') });
  if (canRunAction('levels')) commands.push({ group: 'Terminal', label: 'Toggle levels & timeframes', detail: 'Swings, pivots and multi-timeframe alignment', icon: 'layers', run: () => runAction('levels') });
  if ($('#symbol-input')) commands.push({ group: 'Terminal', label: 'Focus symbol search', detail: 'Jump to the ticker field', icon: 'search', hint: '/', run: () => openCommand() });

  function navigate(href) {
    if (href === location.pathname + location.search) return;
    if (!document.dispatchEvent(new CustomEvent('workspace-route',{cancelable:true,detail:href}))) return;
    location.href = href;
  }

  function runAction(action) {
    if (action === 'watchlist') { toggleWatchlist(); return; }
    const trigger = $(`#${action}-panel-toggle`) || (action === 'backtest' ? $('#backtest-toggle') : null);
    trigger?.click();
  }

  function toggleWatchlist() {
    if (workspace === 'terminal') return act('watchlist');
    const panel = $('#watchlist-panel');
    if (!panel) return;
    if (panel.hidden) {
      const expand = $('#watchlist-expand');
      if (expand && !expand.hidden) expand.click();
      else if ($('#mobile-watchlist-toggle')) $('#mobile-watchlist-toggle').click();
      else panel.hidden = false;
    } else {
      const collapse = $('#watchlist-toggle');
      if (collapse && getComputedStyle(collapse).display !== 'none') collapse.click();
      else if ($('#mobile-watchlist-toggle')) $('#mobile-watchlist-toggle').click();
      else panel.hidden = true;
    }
    syncPanelState();
  }

  function runCommand(item) {
    closeCommand();
    if (!item) return;
    if (commands.includes(item)) {
      recent = [item.label, ...recent.filter(label=>label!==item.label)].slice(0,5);
      saveHistory();
    }
    // Let the overlay release focus before the action opens a panel, modal or route.
    window.setTimeout(() => { try { item.run(); } catch { /* action is best-effort */ } }, 0);
  }

  function openSymbol(symbol) {
    const normalized = String(symbol || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12);
    if (!normalized) return;
    const input = $('#symbol-input');
    const form = $('#search-form');
    if (input && form) {
      input.value = normalized;
      form.requestSubmit();
      input.focus();
    } else {
      location.href = `/terminal.html?symbol=${encodeURIComponent(normalized)}`;
    }
  }

  function commandMatches(command, query) {
    if (!query) return true;
    const haystack = `${command.label} ${command.detail || ''} ${command.keywords || ''}`.toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every(token => haystack.includes(token));
  }

  function shouldSearchSymbols(query) {
    const value = query.trim();
    if (!value || value.includes(' ') || value.length > 12) return false;
    if (!/^[a-z0-9.-]+$/i.test(value)) return false;
    return !SYMBOL_STOPWORDS.has(value.toLowerCase());
  }

  function symbolItems(query) {
    const value = query.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12);
    if (!value) return [];
    const items = [{
      group: 'Symbols',
      label: `Open ${value} in terminal`,
      detail: 'Load the ticker on the charting workspace',
      icon: 'search',
      hint: '↵',
      run: () => openSymbol(value),
    }];
    for (const result of suggestions) {
      if (result.symbol === value) continue;
      items.push({
        group: 'Symbols',
        label: result.symbol,
        detail: [result.description, result.exchange].filter(Boolean).join(' · '),
        icon: 'chart',
        run: () => openSymbol(result.symbol),
      });
    }
    return items;
  }

  function createCommandItem(item) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shell-command-item';
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', 'false');
    const iconEl = document.createElement('span');
    iconEl.className = 'shell-command-icon';
    iconEl.innerHTML = icon(item.icon || 'arrow', 16);
    const copy = document.createElement('span');
    copy.className = 'shell-command-copy';
    const label = document.createElement('strong');
    label.textContent = item.label;
    copy.append(label);
    if (item.detail) {
      const detail = document.createElement('small');
      detail.textContent = item.detail;
      copy.append(detail);
    }
    button.append(iconEl, copy);
    if (item.hint) {
      const hint = document.createElement('kbd');
      hint.className = 'shell-kbd';
      hint.textContent = item.hint;
      button.append(hint);
    }
    button.addEventListener('mousemove', () => selectCommand(commandItems.indexOf(item)));
    button.addEventListener('click', () => runCommand(item));
    return button;
  }

  function renderCommandList(query = '') {
    const groups = new Map();
    const matches = commands.filter(command => commandMatches(command, query));
    if (!query) {
      for (const [name,labels] of [['Favorites',favorites],['Recent',recent]]) {
        const entries = labels.map(label=>matches.find(command=>command.label===label)).filter(Boolean);
        if (entries.length) groups.set(name,entries);
      }
    }
    if (shouldSearchSymbols(query)) {
      const symbols = symbolItems(query);
      if (symbols.length) groups.set('Symbols', symbols);
    }
    for (const command of matches) {
      if (!query && (favorites.includes(command.label) || recent.includes(command.label))) continue;
      if (!groups.has(command.group)) groups.set(command.group, []);
      groups.get(command.group).push(command);
    }

    commandItems = [];
    commandList.replaceChildren();
    for (const [group, items] of groups) {
      if (!items.length) continue;
      const section = document.createElement('div');
      section.className = 'shell-command-group';
      const heading = document.createElement('span');
      heading.className = 'shell-command-group-label';
      heading.textContent = group;
      section.append(heading);
      for (const item of items) {
        commandItems.push(item);
        const row = document.createElement('div');
        row.className = 'au-command-row';
        row.append(createCommandItem(item));
        if (commands.includes(item)) {
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.innerHTML = icon('star',15);
          pin.setAttribute('aria-label','Favorite ' + item.label);
          pin.setAttribute('aria-pressed',String(favorites.includes(item.label)));
          pin.onclick = () => {
            favorites = favorites.includes(item.label) ? favorites.filter(l=>l!==item.label) : [...favorites,item.label];
            saveHistory();
            renderCommandList(commandInput.value);
            commandInput.focus();
          };
          row.append(pin);
        }
        section.append(row);
      }
      commandList.append(section);
    }
    if (!commandItems.length) {
      const empty = document.createElement('p');
      empty.className = 'shell-command-empty';
      empty.textContent = 'No symbol, workspace or action matches that search.';
      commandList.append(empty);
    }
    selectCommand(0);
  }

  function selectCommand(index) {
    if (!commandItems.length) { selectedIndex = 0; return; }
    selectedIndex = Math.max(0, Math.min(commandItems.length - 1, index));
    const nodes = $$('.shell-command-item', commandList);
    nodes.forEach((node, nodeIndex) => {
      const selected = nodeIndex === selectedIndex;
      node.classList.toggle('is-selected', selected);
      node.setAttribute('aria-selected', String(selected));
    });
    nodes[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }

  function fetchSuggestions(query) {
    suggestionController?.abort();
    if (!shouldSearchSymbols(query)) { suggestions = []; return; }
    const controller = new AbortController();
    suggestionController = controller;
    searchSymbols(query.trim(), controller.signal)
      .then(list => {
        if (controller.signal.aborted || commandOverlay.hidden) return;
        suggestions = Array.isArray(list) ? list.slice(0, 5) : [];
        if (commandInput.value.trim() === query.trim()) renderCommandList(commandInput.value);
      })
      .catch(() => { /* palette remains usable without suggestions */ });
  }

  function openCommand(initial = '') {
    lastFocus = document.activeElement;
    closeHelp();
    commandOverlay.hidden = false;
    document.body.classList.add('shell-command-open');
    commandInput.value = initial;
    suggestions = [];
    renderCommandList(initial);
    commandInput.focus();
    commandInput.select();
  }

  function closeCommand() {
    if (commandOverlay.hidden) return;
    commandOverlay.hidden = true;
    document.body.classList.remove('shell-command-open');
    if (lastFocus instanceof HTMLElement) lastFocus.focus();
  }

  function openHelp() {
    closeCommand();
    lastFocus = document.activeElement;
    helpOverlay.hidden = false;
    document.body.classList.add('shell-command-open');
    $('[data-shell-close-help]', helpOverlay)?.focus();
  }

  function closeHelp() {
    if (helpOverlay.hidden) return;
    helpOverlay.hidden = true;
    document.body.classList.remove('shell-command-open');
    if (lastFocus instanceof HTMLElement) lastFocus.focus();
  }

  commandInput.addEventListener('input', () => {
    suggestions = [];
    renderCommandList(commandInput.value);
    clearTimeout(suggestionTimer);
    const value = commandInput.value;
    suggestionTimer = window.setTimeout(() => fetchSuggestions(value), 180);
  });
  commandInput.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); selectCommand(selectedIndex + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); selectCommand(selectedIndex - 1); }
    else if (event.key === 'Enter') { event.preventDefault(); runCommand(commandItems[selectedIndex]); }
    else if (event.key === 'Escape') { event.preventDefault(); closeCommand(); }
    else if (event.key === 'Tab') trapFocus(event, commandDialog);
  });
  commandOverlay.addEventListener('pointerdown', event => { if (event.target === commandOverlay) closeCommand(); });
  helpOverlay.addEventListener('pointerdown', event => { if (event.target === helpOverlay) closeHelp(); });
  $('[data-shell-close-help]', helpOverlay)?.addEventListener('click', closeHelp);
  helpOverlay.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeHelp(); }
    else if (event.key === 'Tab') trapFocus(event, helpDialog);
  });

  function trapFocus(event, container) {
    const focusable = $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', container)
      .filter(element => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  // Rail behaviour ------------------------------------------------------------
  const mobileQuery = window.matchMedia('(max-width: 1000px)');
  const railToggle = $('#shell-rail-toggle', rail);
  const railIcons = {
    collapsed: icon('chevronRight', 14),
    expanded: icon('chevronLeft', 14),
    mobile: icon('close', 14),
  };

  function isRailOpen() { return rail.classList.contains('is-open'); }

  function syncRailControl() {
    const expanded = rail.classList.contains('is-expanded');
    const open = isRailOpen();
    railToggle?.setAttribute('aria-expanded', String(mobileQuery.matches ? open : expanded));
    if (railToggle) {
      const toggleIcon = $('#shell-rail-toggle-icon', railToggle);
      const label = $('.shell-rail-label', railToggle);
      const iconMarkup = mobileQuery.matches ? railIcons.mobile : expanded ? railIcons.expanded : railIcons.collapsed;
      if (toggleIcon) toggleIcon.innerHTML = iconMarkup;
      if (label) label.textContent = mobileQuery.matches ? 'Close navigation' : expanded ? 'Collapse rail' : 'Expand rail';
      railToggle.setAttribute('aria-label', mobileQuery.matches ? 'Close navigation' : expanded ? 'Collapse navigation' : 'Expand navigation');
    }
    menuButton?.setAttribute('aria-expanded', String(open));
  }

  function setRailExpanded(expanded) {
    rail.classList.toggle('is-expanded', expanded);
    document.body.classList.toggle('shell-rail-expanded', expanded);
    try { localStorage.setItem(RAIL_STORAGE, expanded ? '1' : '0'); } catch { /* storage unavailable */ }
    syncRailControl();
  }

  function setRailOpen(open) {
    rail.classList.toggle('is-open', open);
    scrim.hidden = !open;
    syncRailControl();
    if (open) $('.shell-rail-item.is-active', rail)?.focus?.();
  }

  function shouldExpandRail() {
    try {
      const preference = localStorage.getItem(RAIL_STORAGE);
      return preference === '1';
    } catch { return false; }
  }
  if (!mobileQuery.matches) {
    if (shouldExpandRail()) {
      rail.classList.add('is-expanded');
      document.body.classList.add('shell-rail-expanded');
    }
  }
  syncRailControl();

  railToggle?.addEventListener('click', () => {
    if (mobileQuery.matches) setRailOpen(false);
    else setRailExpanded(!rail.classList.contains('is-expanded'));
  });
  menuButton?.addEventListener('click', () => setRailOpen(!isRailOpen()));
  scrim.addEventListener('click', () => setRailOpen(false));
  mobileQuery.addEventListener('change', () => {
    setRailOpen(false);
    if (mobileQuery.matches) {
      rail.classList.remove('is-expanded');
      document.body.classList.remove('shell-rail-expanded');
    } else {
      if (shouldExpandRail()) {
        rail.classList.add('is-expanded');
        document.body.classList.add('shell-rail-expanded');
      }
    }
    syncRailControl();
  });

  // Rail actions --------------------------------------------------------------
  $$('[data-shell-action]', rail).forEach(button => {
    button.addEventListener('click', () => {
      if (mobileQuery.matches) setRailOpen(false);
      runAction(button.dataset.shellAction);
    });
  });
  $('[data-shell-command]', rail)?.addEventListener('click', () => {
    if (mobileQuery.matches) setRailOpen(false);
    openCommand();
  });
  $('[data-shell-help]', rail)?.addEventListener('click', () => {
    if (mobileQuery.matches) setRailOpen(false);
    openHelp();
  });
  commandTrigger?.addEventListener('click', () => openCommand());

  // Panel state ---------------------------------------------------------------
  function syncPanelState() {
    const state = {
      watchlist: Boolean($('#watchlist-panel') && !$('#watchlist-panel').hidden),
      ai: Boolean($('#ai-analysis') && !$('#ai-analysis').hidden),
      orderflow: Boolean($('#orderflow-panel') && !$('#orderflow-panel').hidden),
      levels: Boolean($('#levels-panel') && !$('#levels-panel').hidden),
    };
    $$('[data-shell-action]', rail).forEach(button => {
      const action = button.dataset.shellAction;
      if (!(action in state)) return;
      button.classList.toggle('is-active', state[action]);
      button.setAttribute('aria-pressed', String(state[action]));
    });
  }

  const panelObserver = new MutationObserver(syncPanelState);
  ['#watchlist-panel', '#ai-analysis', '#orderflow-panel', '#levels-panel'].forEach(selector => {
    const panel = $(selector);
    if (panel) panelObserver.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  });
  syncPanelState();

  // On phones and small tablets the watchlist starts closed so the chart owns
  // the first screen. It remains one tap away in the app bar or command palette.
  if (window.matchMedia('(max-width: 900px)').matches) {
    const watchlist = $('#watchlist-panel');
    if (watchlist) watchlist.hidden = true;
    syncPanelState();
  }

  // Resizable watchlist -------------------------------------------------------
  const chartWorkspace = $('.chart-workspace', app);
  const watchlistPanel = $('#watchlist-panel', app);
  if (workspace !== 'terminal' && chartWorkspace && watchlistPanel) {
    const resizer = document.createElement('div');
    resizer.className = 'shell-resizer';
    resizer.id = 'shell-resizer';
    resizer.setAttribute('role', 'separator');
    resizer.setAttribute('aria-orientation', 'vertical');
    resizer.setAttribute('aria-label', 'Resize watchlist panel');
    resizer.setAttribute('aria-valuemin', '232');
    resizer.setAttribute('aria-valuemax', '480');
    resizer.tabIndex = 0;
    chartWorkspace.append(resizer);

    const root = document.documentElement;
    const readWidth = () => {
      const value = Number.parseFloat(getComputedStyle(root).getPropertyValue('--panel-width'));
      return Number.isFinite(value) ? value : 296;
    };
    const clampWidth = value => Math.max(232, Math.min(Math.min(480, window.innerWidth * 0.42), value));
    const setWidth = (value, persist = false) => {
      const width = Math.round(clampWidth(value));
      root.style.setProperty('--panel-width', `${width}px`);
      resizer.setAttribute('aria-valuenow', String(width));
      if (persist) { try { localStorage.setItem(PANEL_STORAGE, String(width)); } catch { /* storage unavailable */ } }
    };

    try {
      const saved = Number(localStorage.getItem(PANEL_STORAGE));
      if (Number.isFinite(saved) && saved >= 232 && saved <= 480) setWidth(saved);
    } catch { /* storage unavailable */ }
    if (!resizer.hasAttribute('aria-valuenow')) resizer.setAttribute('aria-valuenow', String(Math.round(readWidth())));

    let dragging = false;
    let startX = 0;
    let startWidth = readWidth();

    resizer.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      dragging = true;
      startX = event.clientX;
      startWidth = readWidth();
      resizer.setPointerCapture(event.pointerId);
      document.body.classList.add('is-resizing');
      event.preventDefault();
    });
    resizer.addEventListener('pointermove', event => {
      if (!dragging) return;
      setWidth(startWidth - (event.clientX - startX));
    });
    const stopDragging = event => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('is-resizing');
      try { resizer.releasePointerCapture(event.pointerId); } catch { /* pointer already released */ }
      setWidth(readWidth(), true);
    };
    resizer.addEventListener('pointerup', stopDragging);
    resizer.addEventListener('pointercancel', stopDragging);
    resizer.addEventListener('dblclick', () => setWidth(296, true));
    resizer.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      setWidth(readWidth() + (event.key === 'ArrowLeft' ? 24 : -24), true);
      syncPanelState();
    });
  }

  // Status bar ----------------------------------------------------------------
  const connectionEl = $('#shell-connection', status);
  const feedEl = $('#shell-feed', status);
  const marketEl = $('#shell-market', status);
  const freshnessEl = $('#shell-freshness', status);
  const clockEl = $('#shell-clock', status);
  const versionEl = $('#shell-version', status);
  if (versionEl) versionEl.textContent = 'v1.0.0';

  let lastTick = null;

  function feedState() {
    const badge = $('#data-provider');
    const text = badge?.textContent?.trim() || '';
    const exchange = $('#exchange')?.textContent || '';
    if (badge?.dataset.kind === 'historical') return 'historical';
    if (['cached','stale'].includes(badge?.dataset.kind)) return 'cached';
    if (/illustrative/i.test(exchange) || /illustrative/i.test(text)) return 'simulated';
    if (badge?.classList.contains('feed-live') || /^LIVE\b/i.test(text)) return 'live';
    if (badge?.classList.contains('feed-delayed') || /DELAYED/i.test(text)) return 'delayed';
    if (badge?.classList.contains('feed-stale') || /STALE|CACHED/i.test(text)) return 'cached';
    if (badge?.classList.contains('feed-offline') || /OFFLINE|UNAVAILABLE/i.test(text)) return 'offline';
    return 'connecting';
  }

  function providerName() {
    const text = $('#data-provider')?.textContent?.trim() || '';
    const provider = text.includes('·') ? text.split('·').pop().trim() : '';
    return provider && !/^(—|-)$/.test(provider) ? provider : '';
  }

  function updateFeedStatus() {
    if (localStatus) {
      const ais = localStatus.id === 'ais-state';
      const message = localStatus.textContent.trim();
      connectionEl.dataset.state = ais ? (localStatus.classList.contains('connected') ? 'connected' : 'degraded') : 'local';
      connectionEl.querySelector('span').textContent = ais ? message : 'Portfolio research';
      connectionEl.title = message;
      feedEl.textContent = ais ? 'Maritime' : localStatus.classList.contains('busy') ? 'Loading history' : 'Historical data';
      return;
    }
    const state = feedState();
    const provider = providerName();
    const feedLabels = {
      live: 'Live',
      delayed: 'Delayed',
      cached: 'Cached',
      simulated: 'Simulated',
      historical: 'Historical',
      offline: 'Unavailable',
      connecting: 'Connecting',
    };
    const badge = $('#data-provider');
    if (badge) badge.dataset.state = state;
    feedEl.textContent = `Feed · ${provider ? `${provider} · ` : ''}${feedLabels[state]}`;

    let connection = 'connected';
    if (!navigator.onLine || state === 'offline') connection = 'offline';
    else if (state === 'cached') connection = 'degraded';
    else if (state === 'connecting') connection = 'connecting';
    connectionEl.dataset.state = connection;
    connectionEl.querySelector('span').textContent = connection === 'offline' ? 'Disconnected' : connection === 'degraded' ? 'Degraded' : connection === 'connecting' ? 'Connecting' : 'Connected';
    connectionEl.title = connection === 'offline'
      ? 'Network or market data feed is disconnected'
      : connection === 'degraded'
        ? 'Showing cached market data'
        : 'Market data feed connected';
    if (state !== 'connecting') {
      if (state === 'offline') lastTick = null;
      updateFreshness();
    }
  }

  function updateMarketStatus() {
    const text = $('#market-state')?.textContent?.trim() || 'Market —';
    const value = text.toLowerCase();
    const state = value.includes('regular') ? 'regular'
      : value.includes('pre') || value.includes('after') ? 'extended'
        : value.includes('closed') ? 'closed'
          : 'unknown';
    marketEl.dataset.state = state;
    marketEl.textContent = text.replace(/^Market\s+/i, 'Market · ');
  }

  function updateFreshness() {
    const asOf = $('#data-provider')?.dataset.asOf;
    if (asOf && feedState() !== 'offline') { freshnessEl.textContent = 'As of ' + asOf; return; }
    if (!lastTick || feedState() === 'offline') { freshnessEl.textContent = 'Time unavailable'; return; }
    const seconds = Math.max(0, Math.round((Date.now() - lastTick) / 1000));
    let label;
    if (seconds < 5) label = 'Just now';
    else if (seconds < 60) label = `${seconds}s ago`;
    else if (seconds < 3600) label = `${Math.floor(seconds / 60)}m ago`;
    else label = `${Math.floor(seconds / 3600)}h ago`;
    freshnessEl.textContent = feedState() === 'cached' ? `Cached · ${label}` : `Received ${label}`;
    freshnessEl.title = `Last observed quote update: ${new Date(lastTick).toLocaleString()}`;
  }

  function updateClock() {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const get = type => parts.find(part => part.type === type)?.value || '00';
    clockEl.textContent = `${get('hour')}:${get('minute')}:${get('second')} ET`;
    clockEl.title = `New York ${new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'full', timeStyle: 'long' }).format(new Date())}`;
  }

  const feedBadge = $('#data-provider');
  const localStatus = !feedBadge && ($('#portfolio-status') || $('#ais-state'));
  for (const field of [!$('#market-state') && marketEl, localStatus && freshnessEl]) {
    if (!field) continue;
    const separator = field.previousElementSibling || field.nextElementSibling;
    if (separator?.classList.contains('shell-status-sep')) separator.remove();
    field.remove();
  }
  const marketBadge = $('#market-state');
  const quotePrice = $('#quote-price');
  const exchange = $('#exchange');
  const feedObserver = new MutationObserver(updateFeedStatus);
  if (localStatus) feedObserver.observe(localStatus,{attributes:true,childList:true,subtree:true});
  if (feedBadge) feedObserver.observe(feedBadge, { attributes: true, attributeFilter: ['class','data-as-of','data-kind'], childList: true, characterData: true, subtree: true });
  if (exchange) feedObserver.observe(exchange, { childList: true, characterData: true, subtree: true });
  const marketObserver = new MutationObserver(() => { updateMarketStatus(); syncPanelState(); });
  if (marketBadge) marketObserver.observe(marketBadge, { childList: true, characterData: true, subtree: true });
  const quoteObserver = new MutationObserver(() => { lastTick = Date.now(); updateFreshness(); });
  if (quotePrice) quoteObserver.observe(quotePrice, { childList: true, characterData: true, subtree: true });

  window.addEventListener('online', updateFeedStatus);
  window.addEventListener('offline', updateFeedStatus);

  updateFeedStatus();
  updateMarketStatus();
  updateClock();
  window.setInterval(() => { updateClock(); updateFreshness(); }, 1000);

  // Keyboard map --------------------------------------------------------------
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (commandOverlay.hidden) openCommand();
      else closeCommand();
      return;
    }
    if (event.key === 'Escape') {
      if (!commandOverlay.hidden) { closeCommand(); return; }
      if (!helpOverlay.hidden) { closeHelp(); return; }
      if (isRailOpen()) { setRailOpen(false); return; }
      if (rail.classList.contains('is-expanded')) { setRailExpanded(false); return; }
    }
    if (event.target.closest('dialog')) return;
    if (isTyping(event.target) || !commandOverlay.hidden || !helpOverlay.hidden) return;
    if (event.key === '?') { event.preventDefault(); openHelp(); return; }
    if (event.key === '/') {
      event.preventDefault();
      openCommand();
      return;
    }
    if (event.key.toLowerCase() === 'g') {
      pendingChord = 'g';
      clearTimeout(chordTimer);
      chordTimer = window.setTimeout(() => { pendingChord = null; }, 1000);
      return;
    }
    if (pendingChord === 'g') {
      const destination = { t: '/terminal.html', b: '/backtest.html', s: '/paper.html', p: '/portfolio.html', m: '/maritime.html', h: '/' }[event.key.toLowerCase()];
      pendingChord = null;
      if (destination) { event.preventDefault(); navigate(destination); }
    }
  });

  return app;
}
