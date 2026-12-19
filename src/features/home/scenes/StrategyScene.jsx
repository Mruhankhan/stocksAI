import React from 'react';
import { SceneHeading } from '../components/Scenes.jsx';

const steps = [
  { number: '01', title: 'Choose a market', value: 'AAPL', detail: 'A real ticker from your research universe' },
  { number: '02', title: 'Set the horizon', value: 'Historical candles', detail: 'A window into how price actually moved' },
  { number: '03', title: 'Shape the logic', value: 'EMA 9 × EMA 21', detail: 'A simple momentum crossover to examine' },
  { number: '04', title: 'Test the idea', value: 'Run the backtest', detail: 'Entries, exits, equity, and risk' },
];

export default function StrategyScene({ progress, onRun }) {
  return <section className="story-scene strategy-scene" id="strategy" aria-labelledby="strategy-title">
    <SceneHeading eyebrow="Strategy development" title="Turn a hypothesis into rules." align="right">Define the market, historical window, entry and exit conditions, costs, and position sizing. A clear idea becomes something you can examine.</SceneHeading>
    <div className="strategy-workbench" style={{ '--strategy-progress': progress }}>
      <div className="workbench-heading"><span>Illustrative strategy builder</span><span className="workbench-status">Research, not a live order</span></div>
      <ol className="strategy-steps">{steps.map((step, index) => <li key={step.number} className={progress > index / steps.length * 0.85 ? 'step-visible' : ''}>
        <span className="strategy-step-number">{step.number}</span><div><h3>{step.title}</h3><strong>{step.value}</strong><p>{step.detail}</p></div>
      </li>)}</ol>
      <div className="workbench-bottom"><span>Long-only momentum crossover</span><button type="button" onClick={onRun}>Run illustrative backtest <span aria-hidden="true">↗</span></button></div>
    </div>
  </section>;
}
