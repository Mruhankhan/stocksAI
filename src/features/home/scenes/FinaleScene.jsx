import React from 'react';
import { Brand, SceneAction } from '../components/Scenes.jsx';

export default function FinaleScene() {
  return <section className="story-scene finale-scene" id="finale" aria-labelledby="finale-title">
    <div className="finale-copy"><p className="scene-eyebrow">Your next chapter starts with a question.</p><h2 id="finale-title">Don’t just trade an idea.<br />Test it.</h2><p>Follow the evidence. Study the past. Build a perspective of your own.</p><SceneAction href="/terminal.html?symbol=AAPL&interval=1m&replay=1">Start Backtesting</SceneAction></div>
    <footer className="cinematic-footer"><a href="/" aria-label="StocksAI home"><Brand /></a><p>Illustrative research, not financial advice.</p><a href="/terminal.html">Enter the terminal</a></footer>
  </section>;
}
