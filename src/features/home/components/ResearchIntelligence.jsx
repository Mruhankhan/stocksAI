import React from 'react';
import { SceneHeading, SceneAction } from './Scenes.jsx';

export default function ResearchIntelligence({ result }) {
  return <>
    <section className="story-scene risk-scene" id="risk" aria-labelledby="risk-title">
      <SceneHeading eyebrow="Risk intelligence" title="Understand what can go wrong.">Returns describe the destination. Drawdown, volatility, exposure, and losing streaks describe the journey your capital would have taken.</SceneHeading>
      <div className="risk-landscape">
        <div className="risk-visual" aria-hidden="true"><div className="risk-contours" /><span>Equity below previous peak</span><strong>−{(result.maxDrawdown * 100).toFixed(2)}%</strong></div>
        <dl className="risk-metrics">
          <div><dt>Maximum drawdown</dt><dd>{(result.maxDrawdown * 100).toFixed(2)}%</dd></div>
          <div><dt>Annualized volatility</dt><dd>{((result.volatility ?? 0) * 100).toFixed(2)}%</dd></div>
          <div><dt>Historical VaR (95%)</dt><dd>{((result.valueAtRisk ?? 0) * 100).toFixed(2)}%</dd></div>
          <div><dt>Historical CVaR (95%)</dt><dd>{((result.conditionalValueAtRisk ?? 0) * 100).toFixed(2)}%</dd></div>
          <div><dt>Market exposure</dt><dd>{((result.exposure ?? 0) * 100).toFixed(1)}%</dd></div>
          <div><dt>Longest losing streak</dt><dd>{result.maxConsecutiveLosses ?? 0}</dd></div>
        </dl>
      </div>
      <p className="section-note">This single-asset example does not establish portfolio correlation or a reliable probability of ruin. Historical tail estimates are not loss limits.</p>
    </section>
    <section className="story-scene optimization-scene" id="optimization" aria-labelledby="optimization-title">
      <SceneHeading eyebrow="Optimization" title="Improve the strategy without fooling yourself." align="right">A parameter peak is a question, not an answer. Separate training from validation and look for stable regions rather than one impressive backtest.</SceneHeading>
      <div className="optimization-layout">
        <div className="parameter-landscape" role="img" aria-label="Illustrative parameter sensitivity surface. Higher returns are not evidence of future performance.">{Array.from({ length: 64 }, (_, index) => <i key={index} style={{ '--height': `${18 + Math.sin(index / 8) * 12 + Math.cos(index % 8) * 10 + (index === 29 ? 28 : 0)}%` }} />)}</div>
        <div className="validation-sequence"><div><span>In-sample</span><strong>Discover</strong><p>Compare EMA combinations on a training window.</p></div><div><span>Walk-forward</span><strong>Challenge</strong><p>Move the window. Test on data the rules did not tune against.</p></div><div><span>Out-of-sample</span><strong>Validate</strong><p>Report weaker results honestly. Reject fragile logic.</p></div></div>
      </div>
    </section>
    <section className="story-scene intelligence-scene" id="research" aria-labelledby="research-title">
      <SceneHeading eyebrow="AI-assisted research" title="A deeper way to investigate the market.">Use an additional perspective to interrogate the evidence—not to manufacture certainty.</SceneHeading>
      <div className="research-prompts">
        <a href="/terminal.html#ai-analysis"><span>01 / Examine</span><h3>What changed in momentum and market structure?</h3><p>Compare actual chart candles with deterministic technical observations.</p></a>
        <a href="/terminal.html#ai-analysis"><span>02 / Challenge</span><h3>Where could this strategy be vulnerable?</h3><p>Ask about drawdowns, costs, sample size, and unsupported assumptions.</p></a>
        <a href="/terminal.html#ai-analysis"><span>03 / Explain</span><h3>What does the statistical result actually say?</h3><p>Turn calculations into questions for your next research iteration.</p></a>
      </div>
      <div className="provider-note"><span className="status-dot" /><p>FreeLLMAPI provides optional AI research routing. Provider status and the served model are visible in the terminal when configured.</p><SceneAction href="/terminal.html#ai-analysis" secondary>Open research assistant</SceneAction></div>
    </section>
  </>;
}
