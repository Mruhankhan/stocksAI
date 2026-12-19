import React, { useMemo, useState } from 'react';
import { createBacktestCandles, runIllustrativeBacktest } from '../illustrative-backtest.js';
import { EquityChart } from './Charts.jsx';
import { SceneHeading } from './Scenes.jsx';

const percent = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
const ratio = value => Number.isFinite(value) ? value.toFixed(2) : '—';

export default function ResearchWorkbench() {
  const [settings, setSettings] = useState({ symbol: 'ILLUSTRATIVE', fast: 9, slow: 21, initialCapital: 10000, feeBps: 5, slippageBps: 2, stopLoss: 0.08, takeProfit: 0.16, positionSize: 0.95 });
  const [applied, setApplied] = useState(settings);
  const [error, setError] = useState('');
  const result = useMemo(() => {
    try {
      return runIllustrativeBacktest(createBacktestCandles(), applied);
    } catch (caught) {
      return { error: caught.message };
    }
  }, [applied]);
  const update = event => {
    const { name, value } = event.target;
    setSettings(current => ({ ...current, [name]: name === 'symbol' ? value.toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12) : Number(value) }));
  };
  const run = event => {
    event.preventDefault();
    if (settings.fast >= settings.slow) {
      setError('The fast EMA must be shorter than the slow EMA.');
      return;
    }
    if (settings.initialCapital <= 0) {
      setError('Starting capital must be greater than zero.');
      return;
    }
    setError('');
    setApplied(settings);
  };
  return <section className="story-scene research-workbench" id="workbench" aria-labelledby="workbench-title">
    <SceneHeading id="workbench-title" eyebrow="The research workbench" title="Change the rules. Read the evidence.">Explore how parameters change a deterministic example. These candles are illustrative, not historical market data or a forecast.</SceneHeading>
    <div className="workbench-layout">
      <form className="parameter-panel" data-tour="home-research-form" onSubmit={run}>
        <div className="panel-heading"><h3>Strategy parameters</h3><span>Illustrative data</span></div>
        <label>Research label<input name="symbol" value={settings.symbol} onChange={update} maxLength={12} /></label>
        <div className="parameter-row"><label>Fast EMA<input name="fast" type="number" min="2" max="100" value={settings.fast} onChange={update} /></label><label>Slow EMA<input name="slow" type="number" min="3" max="110" value={settings.slow} onChange={update} /></label></div>
        <label>Starting capital<input name="initialCapital" type="number" min="100" step="100" value={settings.initialCapital} onChange={update} /></label>
        <div className="parameter-row"><label>Fees (bps)<input name="feeBps" type="number" min="0" max="100" step="1" value={settings.feeBps} onChange={update} /></label><label>Slippage (bps)<input name="slippageBps" type="number" min="0" max="100" step="1" value={settings.slippageBps} onChange={update} /></label></div>
        <div className="parameter-row"><label>Stop-loss<input name="stopLoss" type="number" min="0.01" max="0.5" step="0.01" value={settings.stopLoss} onChange={update} /></label><label>Take-profit<input name="takeProfit" type="number" min="0.01" max="1" step="0.01" value={settings.takeProfit} onChange={update} /></label></div>
        <label>Position size<input name="positionSize" type="range" min="0.1" max="1" step="0.05" value={settings.positionSize} onChange={update} /><span>{Math.round(settings.positionSize * 100)}% of available equity</span></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="run-research">Run illustrative backtest</button>
        <a href="/terminal.html?symbol=AAPL&interval=1D&replay=1" className="workbench-terminal-link">Research actual market data in the terminal</a>
      </form>
      <div className="workbench-results" aria-live="polite">
        <div className="panel-heading"><h3>{applied.symbol} / EMA crossover</h3><span>{result.error ? 'Unable to calculate' : `${result.totalTrades} closed trades`}</span></div>
        {result.error ? <div className="empty-research"><h3>Adjust the research window.</h3><p>{result.error}</p></div> : <>
          <EquityChart result={result} compare />
          <dl className="research-metrics">
            <div><dt>Total return</dt><dd>{percent(result.totalReturn)}</dd></div>
            <div><dt>CAGR</dt><dd>{Number.isFinite(result.cagr) ? percent(result.cagr) : '—'}</dd></div>
            <div><dt>Sharpe</dt><dd>{ratio(result.sharpe)}</dd></div>
            <div><dt>Sortino</dt><dd>{ratio(result.sortino)}</dd></div>
            <div><dt>Max drawdown</dt><dd>{percent(result.maxDrawdown)}</dd></div>
            <div><dt>Profit factor</dt><dd>{ratio(result.profitFactor)}</dd></div>
            <div><dt>Win rate</dt><dd>{percent(result.winRate)}</dd></div>
            <div><dt>Expectancy</dt><dd>{percent(result.expectancyReturn)}</dd></div>
          </dl>
          {result.totalTrades === 0 && <p className="empty-notice">No crossover entries occurred in this illustrative window. Try a different EMA pair; no performance has been inferred.</p>}
          <p className="research-method">Signals are evaluated at candle close. New positions execute at the next candle’s open. Results include configured execution costs where supported. This is a learning tool, not investment advice.</p>
        </>}
      </div>
    </div>
  </section>;
}
