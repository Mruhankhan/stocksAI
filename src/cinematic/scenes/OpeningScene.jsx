import React from 'react';
import { SceneAction } from '../components/Scenes.jsx';

export default function OpeningScene() {
  return <section className="story-scene opening-scene" id="opening" aria-labelledby="opening-title">
    <div className="opening-copy">
      <p className="scene-eyebrow">Quantitative research, made tangible</p>
      <h1 id="opening-title">Every strategy<br />has a story.<br /><span>Test yours.</span></h1>
      <p className="opening-description">Explore historical markets, build quantitative trading strategies, and uncover the performance, risk, and behavior behind every trading decision.</p>
      <div className="scene-actions"><SceneAction href="/terminal.html?symbol=AAPL&interval=1m&replay=1">Start Backtesting</SceneAction><SceneAction href="#market" secondary>Explore the Platform</SceneAction></div>
    </div>
    <div className="opening-caption"><span className="caption-rule" /><p>From a first idea<br />to evidence you can examine.</p></div>
    <div className="scroll-invitation"><span>Follow the light</span><span className="scroll-line" /></div>
  </section>;
}
