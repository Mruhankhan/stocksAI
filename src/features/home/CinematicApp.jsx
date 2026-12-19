import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Brand, SceneAction } from './components/Scenes.jsx';
import OpeningScene from './scenes/OpeningScene.jsx';
import MarketScene from './scenes/MarketScene.jsx';
import StrategyScene from './scenes/StrategyScene.jsx';
import BacktestScene from './scenes/BacktestScene.jsx';
import AnalysisScene from './scenes/AnalysisScene.jsx';
import FinaleScene from './scenes/FinaleScene.jsx';
import ResearchWorkbench from './components/ResearchWorkbench.jsx';
import ResearchIntelligence from './components/ResearchIntelligence.jsx';
import { createBacktestCandles, runIllustrativeBacktest } from './illustrative-backtest.js';

const MarketWorld = lazy(() => import('./scene/MarketWorld.jsx'));
gsap.registerPlugin(ScrollTrigger);
const chapters = ['opening', 'market', 'strategy', 'backtest', 'analysis', 'risk', 'optimization', 'research', 'finale'];

export default function CinematicApp() {
  const root = useRef(null);
  const story = useRef(0);
  const candles = useMemo(() => createBacktestCandles(), []);
  const result = useMemo(() => runIllustrativeBacktest(candles), [candles]);
  const [progress, setProgress] = useState(0);
  const [replayProgress, setReplayProgress] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [webgl, setWebgl] = useState(true);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [visible, setVisible] = useState(!document.hidden);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = event => setReducedMotion(event.matches);
    const onVisibility = () => setVisible(!document.hidden);
    preference.addEventListener('change', change);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      preference.removeEventListener('change', change);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const context = gsap.context(() => {
      ScrollTrigger.create({
        trigger: root.current,
        start: 'top top',
        end: 'bottom bottom',
        scrub: reducedMotion ? false : 0.5,
        onUpdate: self => {
          story.current = reducedMotion ? 0 : self.progress;
          setProgress(self.progress);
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
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const goToBacktest = () => {
    setReplayProgress(0.03);
    setPlaying(!reducedMotion);
    document.querySelector('#backtest')?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' });
  };
  const activeChapter = chapters.reduce((active, id, index) => {
    const element = document.getElementById(id);
    return element && element.getBoundingClientRect().top < window.innerHeight * 0.48 ? index : active;
  }, 0);

  return <div className={`market-story ${reducedMotion ? 'reduced-motion' : ''}`} ref={root}>
    <a href="#main-content" className="skip-link">Skip to research</a>
    <header className="site-header">
      <a className="brand-link" href="/" aria-label="StocksAI home"><Brand /></a>
      <button type="button" className="navigation-toggle" aria-expanded={menuOpen} aria-controls="primary-navigation" onClick={() => setMenuOpen(current => !current)}>{menuOpen ? 'Close' : 'Menu'}</button>
      <nav id="primary-navigation" className={`story-nav ${menuOpen ? 'navigation-open' : ''}`} aria-label="Primary navigation" onClick={() => setMenuOpen(false)}>
        <a href="#market">Market</a><a href="#strategy">Strategies</a><a href="#backtest">Backtesting</a><a href="#research">Research</a><a href="https://github.com/Mruhankhan/stocksAI/tree/main/docs">Documentation</a>
      </nav>
      <SceneAction href="/terminal.html">Enter Terminal</SceneAction>
    </header>
    {webgl && <Suspense fallback={<div className="world-fallback" aria-hidden="true" />}>
      <div className={`market-world ${ready ? 'world-ready' : ''}`} aria-hidden="true">
        {visible && <MarketWorld story={story} reducedMotion={reducedMotion} onReady={() => setReady(true)} onError={() => setWebgl(false)} />}
      </div>
    </Suspense>}
    {!webgl && <div className="world-fallback" aria-hidden="true" />}
    <main className="cinematic-track" id="main-content">
      <OpeningScene />
      <MarketScene candles={candles} progress={reducedMotion ? 1 : Math.min(1, progress * 5)} />
      <StrategyScene progress={1} onRun={goToBacktest} />
      <BacktestScene candles={candles} result={result} progress={reducedMotion ? 1 : replayProgress} playing={playing} onToggle={() => { if (replayProgress >= 1) setReplayProgress(0); setPlaying(current => !current); }} />
      <AnalysisScene result={result} />
      <ResearchIntelligence result={result} />
      <ResearchWorkbench />
      <FinaleScene />
    </main>
    <nav className="journey-progress" aria-label="Research chapters">{chapters.map((id, index) => <a key={id} href={`#${id}`} className={activeChapter === index ? 'active' : ''} aria-label={`Go to ${id}`}><span /></a>)}</nav>
  </div>;
}
