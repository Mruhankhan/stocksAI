import React from 'react';
import { SceneHeading } from '../components/Scenes.jsx';
import { MarketCandles } from '../components/Charts.jsx';

export default function MarketScene({ candles, progress }) {
  return <section className="story-scene market-scene" id="market" aria-labelledby="market-title">
    <SceneHeading number="01" eyebrow="Enter the market" title="History leaves a trail.">Before a strategy has a future, it has a past. Read price, volume, and momentum in the context of the market that shaped them.</SceneHeading>
    <div className="scene-chart-frame market-frame"><MarketCandles candles={candles} progress={progress} title="A market, before the idea" /></div>
    <div className="scene-annotation market-annotation"><span className="annotation-line" /><p>Candlesticks become the architecture.<br />Every movement is part of the evidence.</p></div>
  </section>;
}
