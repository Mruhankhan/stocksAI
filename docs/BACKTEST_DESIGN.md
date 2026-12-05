# Backtesting terminal: visual design

This covers the visual redesign of `/backtest.html`. It changes presentation only: the engine, data and calculations are untouched.

## Problems in the previous version

Taken from screenshots of every tab at 1600×1000 and on an iPhone 13.

1. **Everything is a rounded, bordered box.** Every section (`.bt-section`) has the same border, radius, header and padding. Metric groups nest boxes inside boxes, so the page reads as a stack of identical cards.
2. **The metric strip is one structure for everything.** Total return, Exposure and "vs SPY" share one tile style. Nothing says which figures matter.
3. **The display face is misused.** Barlow Condensed at 24–28 px is used for every figure and for the strategy name, so the editor looks like a poster title.
4. **The navy-violet tint is everywhere.** A blue-black base, violet hover borders, violet-washed selected rows and a violet filled primary button add up to a "purple dashboard".
5. **The strategy editor is a generic settings form.** Fields are stacked with a hint under each and grouped in big collapsible cards. Entry and exit rules look the same as costs.
6. **Optimisation parameters are a stack of boxed checkboxes** with From/To/Step fields underneath. It should be a table.
7. **Mobile is the desktop shrunk.**
   - The header wraps to three rows of 44 px controls.
   - The rail summary and a 30 px strategy title fill the first screen.
   - The tab strip clips "Analytics".
   - Tables are only reachable by sideways scrolling, with no anchor column.
8. **Charts ignored the page palette.** They read tokens from `:root`, but the overrides were set on `body`.

## Identity: a ruled instrument panel

The terminal is a set of flush panes tiled edge to edge. Hairlines separate them; there are no floating cards. The chart pane is the largest and darkest surface on every analysis tab. Everything else is quieter, smaller and set in columns.

Colour carries meaning only:

- Violet means "selected or yours": the active tab, focus, your trade entries and the run action.
- Green and red mean gain and loss.
- Amber means a warning or delayed data.
- Muted blue means a benchmark or reference series.

### Palette (graphite, not navy)

| Token | Hex | Use |
| --- | --- | --- |
| `--ws` | `#0B0C0E` | Workspace and chart background (near-black, neutral) |
| `--pane` | `#111316` | Panes, header |
| `--pane-2` | `#16191D` | Pane headers, inputs, raised strips |
| `--slate` | `#1D2126` | Selected rows, active segment, hover |
| `--rule` | `#24282E` | Hairlines between panes and rows |
| `--rule-strong` | `#323840` | Control borders |
| `--ink` / `--ink-2` / `--muted` | `#E3E6EA` / `#A4ABB4` / `#6C737D` | Text tiers |
| `--violet` | `#9C8CF2` | Selection, focus, entry marks, the Run button |
| `--pos` / `--neg` | `#3DB27E` / `#E2584F` | Gain and loss |
| `--amber` | `#D6A03F` | Warnings, delayed data |
| `--blue` | `#6F9BD2` | Benchmark and reference series |

### Typography

- **IBM Plex Sans** (400/500/600) for interface text and headings.
- **IBM Plex Mono** (400/500) only for figures that are read or compared: prices, returns, ratios, timestamps, symbols and table numbers. Labels stay in sans.
- Scale:
  - 11 px for labels and meta;
  - 12 px for body text and tables;
  - 13 px for pane titles and inputs;
  - 15 px for prices;
  - 22 px for the four lead figures of a result only.
- Headings are sentence case at 600 weight. There is no caps tracking and no condensed display face.

### Spacing and form

- Spacing scale: 2, 4, 8, 12, 16, 24 px.
- Pane padding is 12 px; table cells are 4 × 8 px.
- Desktop controls are 26 px tall; mobile controls are 40 px.
- Panes have no radius and are separated by 1 px gaps on the rule colour.
- Controls and segmented buttons use a 3 px radius. Nothing is pill-shaped.
- No shadows except on floating layers (menus, dialog, toast).
- Motion is used only where it reports a state:
  - the run indicator pulses while running;
  - the progress bar fills;
  - details panels open.
  - All of it is off under `prefers-reduced-motion`.

## Components

- **Header (44 px).**
  - Left: symbol field, then ticker, exchange, price and change in mono.
  - Middle: timeframe, loaded coverage, the candle-data badge (*Historical · yahoo*, coloured by meaning) and the session.
  - Right: run state, then Save, Run backtest (the only filled control) and Paper.
- **Function strip (32 px).**
  - Each workspace has its keyboard number (Alt+1 to Alt+8, which the strip really implements).
  - The active item joins the pane below: same surface, violet top rule, no fill colour.
- **Statement.** Each result leads with four figures: total return, CAGR, Sharpe and max drawdown. Secondary figures follow in a key/value ledger with right-aligned mono values. These are two different structures for two levels of importance.
- **Ledger.** Every grouped metric list (analytics, risk, provenance) uses ledger rows: label left, value right, hairline between rows. These are not tiles.
- **Strategy editor.**
  - Left: the rules as readable logic lines (`IF` / `AND` / `OR`). Entry blocks carry a green rule and exit blocks a red one; each long or short side is labelled.
  - Right: a property inspector (label left, compact control right) for market, sizing and risk, and costs. Hints move to tooltips, except the two that change results.
  - The library sits below the inspector.
- **Optimiser.**
  - The parameter picker is a table: include, parameter, current, from, to, step, count.
  - Method and objective are compact property rows.
  - The result leads with the verdict line, then IS vs OOS as a table, the heatmaps and the top trials.
- **Replay and paper.** Each has a mode strip naming what is simulated and against which data. The order ticket is a dense vertical form, with buy and sell coloured by meaning.

## Desktop and mobile

**Desktop (≥ 1200 px)**

- Strategy rail of 232 px plus the workspace.
- Analysis tabs tile two or three panes per row, with the chart pane widest.

**Tablet (900–1200 px)**

- The rail collapses to a summary line.
- Pane rows stack to two columns.

**Mobile (< 900 px)**

- **Header.** Two compact rows:
  - row 1: menu, symbol, price and change;
  - row 2: timeframe, data badge and run state.
- **Navigation.** The function strip scrolls sideways with snap and an edge fade. It is never clipped without a cue.
- **Actions.** Save, Run and Paper move to a fixed action bar at the bottom, at thumb height.
- **Content.**
  - The rail is a one-line collapsed summary.
  - Panes stack.
  - The statement becomes a 2×2 block.
  - Tables keep their first column sticky while the rest scrolls.
  - The rule editor stacks each condition vertically.

## Critique against the frontend-design principles

- **"Hairline rules, zero radius, dense columns" is one of the listed defaults.** The brief explicitly asks for dividers over cards, so I keep them. To make it this product's rather than a broadsheet's:
  - the tiling is by function (chart, ledger, inspector), not by newspaper column;
  - controls keep a 3 px radius;
  - violet appears only as a state signal.
- **"Monospace for small data labels" is also a listed default.** Here mono is limited to figures and symbols, which is where a trader compares digits. Every label stays in sans.
- **"Meta strings joined with middle dots" was all over the previous rail, coverage and replay text.** It is replaced with structured rows. The data badge keeps one internal separator because the shell parses it.
- **"Everything the same structure."** The statement, ledger, inspector, rule lines and tables are deliberately different shapes, so importance and type of information are visible before reading.
- **"One bold element."** That element is the chart pane with violet trade marks. The header, strip and ledgers are kept quiet to serve it.
