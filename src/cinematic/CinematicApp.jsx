import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import PaintedWorld from './components/PaintedWorld.jsx';
import { Brand, SceneAction } from './components/Scenes.jsx';
import OpeningScene from './scenes/OpeningScene.jsx';
import MarketScene from './scenes/MarketScene.jsx';
import StrategyScene from './scenes/StrategyScene.jsx';
import BacktestScene from './scenes/BacktestScene.jsx';
import AnalysisScene from './scenes/AnalysisScene.jsx';
import FinaleScene from './scenes/FinaleScene.jsx';
import { createBacktestCandles, runIllustrativeBacktest } from '../backtesting/illustrativeBacktest.js';

gsap.registerPlugin(ScrollTrigger);

const clamp = value => Math.max(0, Math.min(1, value));

export default function CinematicApp() {
  const root = useRef(null);
  const candles = useMemo(() => createBacktestCandles(), []);
  const result = useMemo(() => runIllustrativeBacktest(candles), [candles]);
  const [progress, setProgress] = useState(0);
  const [replayProgress, setReplayProgress] = useState(0.28);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const playbackRef = useRef(null);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = event => setReducedMotion(event.matches);
    preference.addEventListener('change', change);
    return () => preference.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    if (reducedMotion) return undefined;
    const context = gsap.context(() => {
      ScrollTrigger.create({
        trigger: root.current,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.75,
        invalidateOnRefresh: true,
        onUpdate: self => setProgress(self.progress),
      });
      ScrollTrigger.create({
        trigger: '#backtest',
        start: 'top 75%',
        end: 'bottom 55%',
        onUpdate: self => {
          playbackRef.current = self.progress;
          setReplayProgress(0.28 + self.progress * 0.72);
        },
      });
    }, root);
    return () => context.revert();
  }, [reducedMotion]);

  useEffect(() => {
    if (!playing) return undefined;
    let frame;
    let previous;
    const tick = time => {
      if (previous !== undefined) {
        setReplayProgress(current => {
          const next = Math.min(1, current + (time - previous) / 16000);
          if (next >= 1) setPlaying(false);
          return next;
        });
      }
      previous = time;
      if (playing) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const goToBacktest = () => {
    setReplayProgress(0.05);
    setPlaying(!reducedMotion);
    document.querySelector('#backtest')?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' });
  };

  return <div className={`autumn-story ${reducedMotion ? 'reduced-motion' : ''}`} ref={root}>
    <a href="#opening" className="skip-link">Skip to StocksAI</a>
    <header className="site-header"><a className="brand-link" href="/" aria-label="StocksAI home"><Brand /></a><nav className="story-nav" aria-label="Research journey"><a href="#market">Market</a><a href="#strategy">Strategy</a><a href="#analysis">Research</a></nav><SceneAction href="/terminal.html">Enter terminal</SceneAction></header>
    <PaintedWorld progress={reducedMotion ? 0 : progress} reducedMotion={reducedMotion} />
    <main className="cinematic-track" id="main-content">
      <OpeningScene />
      <MarketScene candles={candles} progress={reducedMotion ? 1 : clamp(progress * 3.2)} />
      <StrategyScene progress={reducedMotion ? 1 : clamp((progress - 0.27) / 0.18)} onRun={goToBacktest} />
      <BacktestScene candles={candles} result={result} progress={reducedMotion ? 1 : replayProgress} playing={playing} onToggle={() => { if (replayProgress >= 1) setReplayProgress(0); setPlaying(current => !current); }} />
      <AnalysisScene result={result} />
      <FinaleScene />
    </main>
    <nav className="journey-progress" aria-label="Homepage chapters">{['opening', 'market', 'strategy', 'backtest', 'analysis', 'finale'].map((id, index) => <a key={id} href={`#${id}`} className={Math.min(5, Math.floor(progress * 6)) === index ? 'active' : ''}><span>{String(index + 1).padStart(2, '0')}</span><span>{['Opening', 'Market', 'Strategy', 'Backtest', 'Analysis', 'Finale'][index]}</span></a>)}</nav>
  </div>;
}
