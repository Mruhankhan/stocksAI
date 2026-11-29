import React, { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MarketLab, ProductStory } from './MarketLab.jsx';

const CinematicScene = lazy(() => import('./scene/CinematicScene.jsx'));
gsap.registerPlugin(ScrollTrigger);

function Arrow() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function Brand() {
  return <span className="brand-lockup"><span className="brand-star" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 28 28" fill="none"><path d="m14 2 3 8 9 1-7 6 2 9-7-5-7 5 2-9-7-6 9-1Z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" /></svg></span><span>STOCKS<span className="brand-ai">AI</span></span></span>;
}

class SceneBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFallback?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function StaticStar() {
  return <svg className="fallback-star" viewBox="0 0 240 240" aria-hidden="true"><defs><linearGradient id="chrome-fallback" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#898393" /><stop offset="0.4" stopColor="#f5f2ff" /><stop offset="0.65" stopColor="#332d43" /><stop offset="1" stopColor="#a48acb" /></linearGradient></defs><path d="m120 20 23 72 74 2-59 45 20 72-58-41-59 41 21-72-60-45 75-2Z" fill="url(#chrome-fallback)" /></svg>;
}

export default function App() {
  const root = useRef(null);
  const sceneRef = useRef(null);
  const reducedMotion = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (reducedMotion.current) return undefined;
    const context = gsap.context(() => {
      const cinematic = { progress: 0 };
      gsap.to(cinematic, {
        progress: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: '.cinematic-track',
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.75,
          invalidateOnRefresh: true,
          onUpdate: () => setProgress(cinematic.progress),
        },
        onUpdate: () => { sceneRef.current = cinematic.progress; },
      });
      const chapters = gsap.utils.toArray('.chapter');
      chapters.forEach(chapter => {
        const copy = chapter.querySelector('.chapter-copy');
        gsap.fromTo(copy, { autoAlpha: 0, y: 24 }, {
          autoAlpha: 1,
          y: 0,
          ease: 'power2.out',
          scrollTrigger: { trigger: chapter, start: 'top 72%', end: 'top 32%', scrub: 0.65 },
        });
        if (!chapter.matches('.chapter-opening, .chapter-finale')) {
          gsap.to(copy, { autoAlpha: 0, y: -18, ease: 'power2.in', scrollTrigger: { trigger: chapter, start: 'bottom 55%', end: 'bottom 20%', scrub: 0.65 } });
        }
      });
      gsap.to('.opening-mark', { autoAlpha: 0, y: -22, scrollTrigger: { trigger: '.chapter-bloom', start: 'top 90%', end: 'top 45%', scrub: true } });
      gsap.to('.opening-scroll', { autoAlpha: 0, scrollTrigger: { trigger: '.chapter-bloom', start: 'top 95%', end: 'top 75%', scrub: true } });
      gsap.fromTo('.scene-loader', { autoAlpha: 1 }, { autoAlpha: 0, duration: 1.2, delay: 0.8, pointerEvents: 'none' });
    }, root);
    return () => context.revert();
  }, []);

  useEffect(() => {
    if (!sceneReady || reducedMotion.current) return;
    ScrollTrigger.refresh();
  }, [sceneReady]);

  return <div className={`cinematic-page ${reducedMotion.current ? 'reduced-motion' : ''}`} ref={root}>
    <a href="#brand-finale" className="skip-link">Skip to StocksAI</a>
    <header className="site-header">
      <a className="brand-link" href="/" aria-label="StocksAI home"><Brand /></a>
      <span className="header-caption">Market intelligence</span>
      <nav className="home-links" aria-label="Product navigation"><a href="#product">Product</a><a href="#market-lab">Market demo</a><a href="#technology">Technology</a></nav>
      <a className="glass-button header-cta" href="/terminal.html">Launch terminal <Arrow /></a>
    </header>

    <div className={`scene-layer ${sceneReady ? 'scene-ready' : ''}`} aria-hidden="true">
      {!sceneFailed && <SceneBoundary onFallback={() => setSceneFailed(true)}>
        <Suspense fallback={null}><CinematicScene sceneRef={sceneRef} reducedMotion={reducedMotion.current} onReady={() => setSceneReady(true)} onError={() => setSceneFailed(true)} /></Suspense>
      </SceneBoundary>}
      {sceneFailed && <div className="fallback-scene"><StaticStar /></div>}
    </div>

    <main className="cinematic-track" id="main-content">
      <section className="chapter chapter-opening" aria-label="StocksAI">
        <div className="opening-mark chapter-copy"><span className="opening-rule" /><p>A new perspective on market intelligence.</p></div>
        <div className="opening-hero"><h1>The market never<br />stands still.</h1><p>Analyze price action, uncover market structure, and turn complex market data into actionable intelligence.</p><div className="opening-actions"><a className="glass-button primary-cta" href="/terminal.html">Explore the terminal <Arrow /></a><a className="terminal-link" href="#market-lab">Try interactive demo <Arrow /></a></div></div>
        <div className="opening-scroll"><span className="scroll-line" /><span>Scroll to explore</span></div>
        <h2 className="visually-hidden">See the market differently.</h2>
      </section>

      <section className="chapter chapter-bloom" aria-labelledby="bloom-title">
        <div className="chapter-copy"><span className="chapter-index">01 / Emergence</span><h2 id="bloom-title">Every signal<br />begins with possibility.</h2><p>A thousand fragments. One expanding perspective.</p></div>
      </section>

      <section className="chapter chapter-flight" aria-labelledby="flight-title">
        <div className="chapter-copy"><span className="chapter-index">02 / Connection</span><h2 id="flight-title">Beyond<br />the noise.</h2><p>Patterns emerge where others see motion.</p></div>
      </section>

      <section className="chapter chapter-intelligence" aria-labelledby="intelligence-title">
        <div className="chapter-copy"><span className="chapter-index">03 / Intelligence</span><h2 id="intelligence-title">A different kind<br />of market mind.</h2><p>Complexity, brought into focus.</p></div>
      </section>

      <section className="chapter chapter-finale" id="brand-finale" aria-labelledby="finale-title">
        <div className="chapter-copy finale-copy">
          <span className="finale-kicker">See beyond the market.</span>
          <h2 id="finale-title">Think Ahead.</h2>
          <p>An intelligent perspective on markets, data, and what comes next.</p>
          <div className="finale-actions"><a className="glass-button primary-cta" href="/terminal.html">Explore StocksAI <Arrow /></a><a className="terminal-link" href="/terminal.html">Enter the Terminal <Arrow /></a></div>
        </div>
        <footer className="site-footer"><Brand /><span>See the market differently.</span></footer>
      </section>
    </main>

    <MarketLab />
    <ProductStory />
    <section className="product-finale" aria-labelledby="next-move-title"><h2 id="next-move-title">The next move<br />starts here.</h2><a className="glass-button primary-cta" href="/terminal.html">Launch StocksAI <Arrow /></a></section>
    <footer className="product-footer"><Brand /><p>Market analysis for thoughtful decisions. Not financial advice.</p><a href="/terminal.html">Enter terminal <Arrow /></a></footer>

    <div className="scene-progress" aria-hidden="true"><span style={{ transform: `scaleY(${Math.max(0.03, progress)})` }} /></div>
    <span className="scene-loader" aria-hidden="true">STOCKSAI</span>
    <p className="visually-hidden" role="status">{sceneReady ? 'Interactive market intelligence scene loaded.' : 'Loading the market intelligence scene.'}</p>
  </div>;
}
