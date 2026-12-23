import React, { useEffect, useRef, useState } from 'react';
import { MarketChart } from '../charts/MarketChart.js';
import { createIllustrativeCandles, fetchMarketChart } from '../charts/data.js';
import { technicalSnapshot } from '../charts/math.js';

const symbols = { NVDA: 'NVIDIA Corporation', MU: 'Micron Technology', AMD: 'Advanced Micro Devices', ALAB: 'Astera Labs', MRVL: 'Marvell Technology', TSLA: 'Tesla, Inc.' };
const intervals = ['1m', '5m', '15m', '1h', '4h', '1D'];

export function MarketLab() {
  const chartRef = useRef(null);
  const engine = useRef(null);
  const request = useRef(null);
  const [symbol, setSymbol] = useState('NVDA');
  const [interval, setInterval] = useState('15m');
  const [live, setLive] = useState(false);
  const [candles, setCandles] = useState(() => createIllustrativeCandles('NVDA', '15m'));
  const [indicators, setIndicators] = useState({ ema9: true, ema21: true, vwap: true });

  useEffect(() => {
    engine.current = new MarketChart(chartRef.current, document.querySelector('#lab-tooltip'));
    return () => { engine.current?.destroy(); request.current?.abort(); };
  }, []);
  useEffect(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const load = async () => {
      try {
        const next = live ? await fetchMarketChart(symbol, interval, controller.signal) : createIllustrativeCandles(symbol, interval);
        if (!controller.signal.aborted) setCandles(next);
      } catch (error) {
        if (error.name !== 'AbortError') setLive(false);
      }
    };
    load();
    return () => controller.abort();
  }, [symbol, interval, live]);
  useEffect(() => { engine.current?.setData(candles); }, [candles]);
  useEffect(() => { if (engine.current) engine.current.indicators = indicators; }, [indicators]);

  const snapshot = technicalSnapshot(candles);
  const last = candles.at(-1);
  const first = candles[0];
  const change = last && first ? (last.close - first.open) / first.open * 100 : 0;
  const rows = snapshot ? [
    ['Market structure', snapshot.structure],
    ['Momentum', `EMA 9 ${snapshot.ema9 > snapshot.ema21 ? 'above' : 'below'} EMA 21`],
    ['Volume', snapshot.volumeRatio === null ? 'Comparison unavailable' : `${snapshot.volumeRatio.toFixed(2)}× recent average`],
    ['Recent range', `${snapshot.low.toFixed(2)} to ${snapshot.high.toFixed(2)}`],
    ['VWAP', snapshot.vwapPosition],
  ] : [];
  return <section className="market-lab" id="market-lab" aria-labelledby="lab-title">
    <div className="lab-heading"><span>Market Lab</span><h2 id="lab-title">The market,<br />in your hands.</h2><p>Experience the market before entering the terminal.</p></div>
    <div className="lab-frame">
      <div className="lab-header"><div><strong>{symbol}</strong><span>{symbols[symbol]}</span></div><div className="lab-price"><strong>{last ? `$${last.close.toFixed(2)}` : '—'}</strong><span className={change >= 0 ? 'positive' : 'negative'}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span></div><span className="lab-data-label">{live ? 'Latest Yahoo Finance data' : 'Illustrative market data'}</span></div>
      <div className="lab-controls"><div className="lab-tabs" role="group" aria-label="Market Lab stock">{Object.keys(symbols).map(ticker => <button key={ticker} type="button" data-lab-symbol={ticker} className={symbol === ticker ? 'active' : ''} onClick={() => setSymbol(ticker)}>{ticker}</button>)}</div><div className="lab-tabs" role="group" aria-label="Market Lab timeframe">{intervals.map(value => <button key={value} type="button" data-lab-interval={value} className={interval === value ? 'active' : ''} onClick={() => setInterval(value)}>{value === '1h' ? '1H' : value === '4h' ? '4H' : value}</button>)}</div></div>
      <div className="lab-content"><div className="lab-chart"><div className="lab-indicators">{Object.keys(indicators).map(name => <button key={name} type="button" className={`${name} ${indicators[name] ? 'active' : ''}`} aria-pressed={indicators[name]} onClick={() => { engine.current?.toggleIndicator(name); setIndicators(current => ({ ...current, [name]: !current[name] })); }}>{name === 'vwap' ? 'VWAP' : name === 'ema9' ? 'EMA 9' : 'EMA 21'}</button>)}</div><canvas ref={chartRef} aria-label={`${symbol} ${interval} candlestick chart with indicators`} /><div id="lab-tooltip" className="lab-tooltip" hidden /></div><aside className="lab-analysis"><span>Technical observations</span><h3>{snapshot?.trend || 'Reading price action'}</h3><dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>Rule-based analysis of {live ? 'provider' : 'illustrative'} data, not a live AI response.</p></aside></div>
      <div className="lab-footer"><button type="button" onClick={() => setLive(value => !value)}>{live ? 'Use illustrative data' : 'Use latest available market data'}</button><a href={`/terminal.html?symbol=${symbol}&interval=${interval}`}>Open full terminal <span aria-hidden="true">→</span></a></div>
    </div>
  </section>;
}

export function ProductStory() {
  return <div className="product-story" id="features">
    <section id="product" className="product-story-intro"><span>StocksAI Market Intelligence</span><h2>Every move<br />has a story.</h2><p>Understand market movements. Discover opportunities. Analyze with intelligence.</p></section>
    <section className="product-feature"><h3>Precision in every candle.</h3><p>Explore candlesticks, EMA 9, EMA 21, session VWAP, and volume in a workspace built for close inspection.</p><a href="/terminal.html">Explore charting <span aria-hidden="true">→</span></a></section>
    <section className="product-feature" id="technology"><h3>Intelligence behind every decision.</h3><p>Use the local technical engine or choose a discovered model through your optional FreeLLMAPI gateway. The actual provider and model are always visible.</p><a href="/terminal.html#ai-analysis">Open AI analysis <span aria-hidden="true">→</span></a></section>
    <section className="product-feature"><h3>Your market. Your edge.</h3><p>Move between watchlist symbols, compare timeframes, mark price levels, and replay real historical candles.</p><a href="/terminal.html">Build your workspace <span aria-hidden="true">→</span></a></section>
  </div>;
}
