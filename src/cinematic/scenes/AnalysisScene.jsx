import React from 'react';
import { SceneHeading, SceneAction } from '../components/Scenes.jsx';
import { EquityChart, DrawdownChart } from '../components/Charts.jsx';

export default function AnalysisScene({ result }) {
  return <section className="story-scene analysis-scene" id="analysis" aria-labelledby="analysis-title">
    <SceneHeading number="04" eyebrow="Analyze the results" title="Look beyond the return.">A useful result is more than a number. Study risk, drawdown, trade history, and the market conditions that helped or challenged the strategy.</SceneHeading>
    <div className="analysis-workspace">
      <div className="analysis-curves"><EquityChart result={result} compare /><DrawdownChart result={result} /></div>
      <div className="analysis-insights">
        <section><h3>Strategy behavior</h3><p>This example makes {result.totalTrades} trades using a fixed EMA crossover. Compare its {((1 + result.totalReturn) * 100).toFixed(2)}% ending equity multiple with the market benchmark, not with a promise of future performance.</p></section>
        <section><h3>Risk in context</h3><p>Maximum drawdown is {(result.maxDrawdown * 100).toFixed(2)}% for this illustrative run. Examine losing periods alongside gains, including the timing and size of each position.</p></section>
        <section><h3>Research, with a second perspective</h3><p>AI can help explain chart observations and potential weaknesses. Your own inspection, data quality, and risk limits still come first.</p><SceneAction href="/terminal.html#ai-analysis" secondary>Open AI research</SceneAction></section>
      </div>
      <details className="trade-history"><summary>Examine illustrative trade history</summary><div><table><thead><tr><th>Entry</th><th>Exit</th><th>Entry price</th><th>Exit price</th><th>Return</th></tr></thead><tbody>{result.trades.map(trade => <tr key={trade.entryIndex}><td>{new Date(trade.entryTime * 1000).toLocaleDateString()}</td><td>{new Date(trade.exitTime * 1000).toLocaleDateString()}</td><td>${trade.entryPrice.toFixed(2)}</td><td>${trade.exitPrice.toFixed(2)}</td><td>{(trade.return * 100).toFixed(2)}%</td></tr>)}</tbody></table></div></details>
    </div>
  </section>;
}
