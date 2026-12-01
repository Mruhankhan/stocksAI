import React, { useMemo, useState } from 'react';
import { calculateEma } from '../../charts/math.js';

const chartWidth = 960;
const chartHeight = 360;
const priceDigits = value => Number(value).toFixed(2);

export function MarketCandles({ candles, progress = 1, trades = [], showIndicators = true, interactive = true, title = 'Historical candles' }) {
  const [hover, setHover] = useState(null);
  const values = useMemo(() => candles.slice(0, Math.max(2, Math.round(candles.length * Math.max(0.03, progress)))), [candles, progress]);
  const min = Math.min(...candles.map(candle => candle.low));
  const max = Math.max(...candles.map(candle => candle.high));
  const range = max - min || 1;
  const y = value => 315 - (value - min) / range * 275;
  const x = index => 28 + index * (904 / Math.max(1, candles.length - 1));
  const ema9 = calculateEma(candles, 9);
  const ema21 = calculateEma(candles, 21);
  const line = points => points.slice(0, values.length).map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(' ');
  return <figure className="cinematic-chart market-candles">
    <figcaption><span>{title}</span><span>Illustrative historical data</span></figcaption>
    <svg viewBox={`0 0 960 ${chartHeight}`} role="img" aria-label="Illustrative candlestick chart with EMA indicators and volume" onPointerLeave={() => setHover(null)}>
      <defs><linearGradient id="chart-paper" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#e5cfaa" stopOpacity=".08" /><stop offset="1" stopColor="#e5cfaa" stopOpacity=".03" /></linearGradient></defs>
      <rect width="960" height="360" fill="url(#chart-paper)" rx="6" />
      {[40, 105, 175, 245, 315].map((row, index) => <g key={row}><path d={`M28 ${row}H932`} stroke="#d8c9b3" strokeOpacity=".25" /><text x="938" y={row + 4} className="chart-axis-text">{priceDigits(max - index * range / 4)}</text></g>)}
      {candles.map((candle, index) => <path key={index} d={`M${x(index)} 322v22`} stroke="#d8c9b3" strokeOpacity=".12" />)}
      {values.map((candle, index) => {
        const rising = candle.close >= candle.open;
        const color = rising ? '#2a78d6' : '#eb6834';
        return <g key={candle.time} className="painted-candle" onPointerEnter={() => interactive && setHover(index)} onPointerDown={() => interactive && setHover(index)} style={{ cursor: interactive ? 'crosshair' : 'default' }}>
          <rect x={x(index) - 5} y="0" width="10" height="330" fill="transparent" />
          <path d={`M${x(index)} ${y(candle.high)}V${y(candle.low)}`} stroke={color} strokeWidth="1.4" />
          <rect x={x(index) - 3.5} y={Math.min(y(candle.open), y(candle.close))} width="7" height={Math.max(1.5, Math.abs(y(candle.open) - y(candle.close)))} rx=".6" fill={color} />
          <rect x={x(index) - 3.5} y={330 - candle.volume / 1700000 * 22} width="7" height={candle.volume / 1700000 * 22} fill={color} opacity=".28" />
        </g>;
      })}
      {showIndicators && <><path d={line(ema9)} stroke="#6250d6" fill="none" strokeWidth="2" strokeLinejoin="round" /><path d={line(ema21)} stroke="#2a78d6" fill="none" strokeWidth="2" strokeLinejoin="round" /></>}
      {trades.map(trade => <g key={`${trade.entryIndex}-${trade.exitIndex}`}>
        <path d={`M${x(trade.entryIndex)} ${y(candles[trade.entryIndex].low) + 12}l-7 12h14Z`} fill="#2a78d6" stroke="#f2e5cd" strokeWidth="2" />
        <text x={x(trade.entryIndex) + 10} y={y(candles[trade.entryIndex].low) + 24} className="trade-label">Entry</text>
        <path d={`M${x(trade.exitIndex)} ${y(candles[trade.exitIndex].high) - 12}l-7-12h14Z`} fill="#eb6834" stroke="#f2e5cd" strokeWidth="2" />
        <text x={x(trade.exitIndex) + 10} y={y(candles[trade.exitIndex].high) - 18} className="trade-label">Exit</text>
      </g>)}
      {hover !== null && candles[hover] && <g className="chart-tooltip" transform={`translate(${Math.min(720, Math.max(12, x(hover) - 80))} 12)`}>
        <rect width="210" height="91" rx="4" fill="#172131" stroke="#b8a488" />
        <text x="12" y="21">{new Date(candles[hover].time * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</text>
        <text x="12" y="44">Open {priceDigits(candles[hover].open)} · High {priceDigits(candles[hover].high)}</text>
        <text x="12" y="64">Low {priceDigits(candles[hover].low)} · Close {priceDigits(candles[hover].close)}</text>
        <text x="12" y="82">Volume {(candles[hover].volume / 1000000).toFixed(2)}M</text>
      </g>}
    </svg>
    {showIndicators && <div className="chart-legend"><span><i className="legend-ema9" />EMA 9</span><span><i className="legend-ema21" />EMA 21</span><span><i className="legend-entry" />Entry</span><span><i className="legend-exit" />Exit</span></div>}
    <details className="chart-table-view"><summary>View candle data</summary><div><table><thead><tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr></thead><tbody>{candles.map(candle => <tr key={candle.time}><td>{new Date(candle.time * 1000).toLocaleDateString()}</td><td>{priceDigits(candle.open)}</td><td>{priceDigits(candle.high)}</td><td>{priceDigits(candle.low)}</td><td>{priceDigits(candle.close)}</td><td>{candle.volume.toLocaleString()}</td></tr>)}</tbody></table></div></details>
  </figure>;
}

export function EquityChart({ result, progress = 1, compare = false }) {
  const [hover, setHover] = useState(null);
  const points = result.equity.slice(0, Math.max(2, Math.round(result.equity.length * Math.max(0.03, progress))));
  const allValues = result.equity.map(point => point.value);
  const min = Math.min(...allValues) * 0.997;
  const max = Math.max(...allValues) * 1.003;
  const range = max - min || 1;
  const x = index => 28 + index * (904 / Math.max(1, result.equity.length - 1));
  const y = value => 295 - (value - min) / range * 235;
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${x(point.index).toFixed(1)} ${y(point.value).toFixed(1)}`).join(' ');
  const activePoint = hover !== null ? result.equity[hover] : null;
  return <figure className="cinematic-chart equity-chart">
    <figcaption><span>Equity curve</span><span>{compare ? 'Strategy vs buy-and-hold benchmark' : 'Illustrative strategy performance'}</span></figcaption>
    <svg viewBox={`0 0 960 ${chartHeight}`} role="img" aria-label="Illustrative equity curve and buy-and-hold benchmark" onPointerLeave={() => setHover(null)}>
      <defs><linearGradient id="equity-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#2a78d6" stopOpacity=".15" /><stop offset="1" stopColor="#2a78d6" stopOpacity="0" /></linearGradient></defs>
      {[60, 120, 180, 240, 295].map(row => <path key={row} d={`M28 ${row}H932`} stroke="#d8c9b3" strokeOpacity=".25" />)}
      <path d={`${path}L${x(points.at(-1).index)} 315L28 315Z`} fill="url(#equity-fill)" />
      {compare && <path d={result.equity.map((point, index) => `${index ? 'L' : 'M'}${x(point.index).toFixed(1)} ${y(result.initialCapital * (1 + result.benchmarkReturn * point.index / (result.equity.length - 1))).toFixed(1)}`).join(' ')} fill="none" stroke="#b8a488" strokeWidth="2" strokeDasharray="7 6" />}
      <path d={path} fill="none" stroke="#2a78d6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {points.map(point => <g key={point.index} onPointerEnter={() => setHover(point.index)}><rect x={x(point.index) - 5} y="30" width="10" height="290" fill="transparent" /><circle cx={x(point.index)} cy={y(point.value)} r="8" fill="transparent" /></g>)}
      <circle cx={x(points.at(-1).index)} cy={y(points.at(-1).value)} r="5" fill="#2a78d6" stroke="#f2e5cd" strokeWidth="2" />
      {activePoint && <g className="chart-tooltip" transform={`translate(${Math.min(730, Math.max(12, x(activePoint.index) - 75))} 18)`}><rect width="190" height="58" rx="4" fill="#172131" stroke="#b8a488" /><text x="12" y="24">Day {activePoint.index + 1}</text><text x="12" y="45">Equity ${activePoint.value.toFixed(2)}</text></g>}
    </svg>
    {compare && <div className="chart-legend"><span><i className="legend-ema21" />Strategy equity</span><span><i className="legend-benchmark" />Buy-and-hold benchmark</span></div>}
    <details className="chart-table-view"><summary>View equity data</summary><div><table><thead><tr><th>Day</th><th>Equity</th><th>Return</th></tr></thead><tbody>{result.equity.map(point => <tr key={point.index}><td>{point.index + 1}</td><td>${point.value.toFixed(2)}</td><td>{((point.value / result.initialCapital - 1) * 100).toFixed(2)}%</td></tr>)}</tbody></table></div></details>
  </figure>;
}

export function DrawdownChart({ result }) {
  let peak = result.initialCapital;
  const points = result.equity.map(point => {
    peak = Math.max(peak, point.value);
    return { ...point, drawdown: (point.value / peak - 1) * 100 };
  });
  const minimum = Math.min(...points.map(point => point.drawdown), -1);
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${28 + point.index * (904 / (points.length - 1))} ${24 + Math.abs(point.drawdown / minimum) * 118}`).join(' ');
  return <figure className="drawdown-chart"><figcaption>Risk below previous equity peak</figcaption><svg viewBox="0 0 960 170" role="img" aria-label="Illustrative strategy drawdown below previous equity peak"><path d="M28 24H932" stroke="#d8c9b3" strokeOpacity=".25" /><path d={`${path}L932 24H28Z`} fill="#eb6834" opacity=".13" /><path d={path} stroke="#eb6834" fill="none" strokeWidth="2" /><text x="28" y="164" className="chart-axis-text">Maximum drawdown {(result.maxDrawdown * 100).toFixed(2)}%</text></svg></figure>;
}
