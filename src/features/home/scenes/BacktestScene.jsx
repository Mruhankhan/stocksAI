import React from 'react';
import { SceneHeading } from '../components/Scenes.jsx';
import { MarketCandles, EquityChart } from '../components/Charts.jsx';

const percent = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';

export default function BacktestScene({ candles, result, progress, playing, onToggle }) {
  const revealed = result.trades.filter(trade => trade.exitIndex <= Math.floor(candles.length * progress));
  const metrics = [
    ['Total return', percent(result.totalReturn)],
    ['Win rate', percent(result.winRate)],
    ['Max drawdown', percent(result.maxDrawdown)],
    ['Sharpe ratio', Number.isFinite(result.sharpe) ? result.sharpe.toFixed(2) : '—'],
    ['Total trades', result.totalTrades.toString()],
  ];
  return <section className="story-scene backtest-scene" id="backtest" aria-labelledby="backtest-title">
    <SceneHeading eyebrow="Historical backtesting" title="Let the idea meet the evidence." align="right">Watch historical candles play forward. Signals become trades. Trades become an equity curve. The result is something you can question.</SceneHeading>
    <div className="backtest-stage">
      <div className="backtest-chart-row"><MarketCandles candles={candles} progress={progress} trades={revealed} title="The strategy, one candle at a time" /><EquityChart result={result} progress={progress} /></div>
      <div className="backtest-playback"><button type="button" onClick={onToggle} aria-label={playing ? 'Pause illustrative backtest' : 'Play illustrative backtest'}><span aria-hidden="true">{playing ? 'Ⅱ' : '▶'}</span>{playing ? 'Pause' : 'Play'} demonstration</button><span>{Math.round(progress * 100)}% of illustrative history</span><span>Deterministic example, not a promise of returns</span></div>
      <dl className="backtest-metrics">{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  </section>;
}
