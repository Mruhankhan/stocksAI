import { createChart, AreaSeries, LineSeries, ColorType } from 'lightweight-charts';
import { defaultStrategy } from '#lib/quant/strategy.js';
import { runStrategyBacktest } from '#lib/quant/backtest.js';
import { analyzeBacktest } from '#lib/quant/analytics.js';
import { icon } from '#components/icons.js';

const fmt = (v,percent=false) => Number.isFinite(v) ? (v*(percent?100:1)).toFixed(2)+(percent?'%':'') : '—';
const date = t => new Date(t*1000).toISOString().slice(0,10);

export function mountResearch(root, history) {
  let curve, symbol, pending;
  const css = key => getComputedStyle(document.documentElement).getPropertyValue(key).trim();
  async function run(ticker, force=false) {
    const token = pending = Symbol();
    symbol = ticker;
    curve?.remove();
    curve = null;
    root.innerHTML='<p class="au-empty" role="status">Loading daily history…</p>';
    try {
      const bars = await history(ticker, force);
      if (token!==pending) return;
      const strategy = defaultStrategy(ticker);
      const start = bars.findIndex(bar=>date(bar.time)>=strategy.start);
      if (start<0 || bars.length-start<30) throw Error('Fewer than 30 daily bars available.');
      const result = runStrategyBacktest(bars,strategy,{tradeStart:start});
      const {summary:m,benchmark,insufficient} = analyzeBacktest(result);
      const rows = [
        ['Total return',fmt(m.totalReturn,true),m.totalReturn,'Historical return after modeled costs'],
        ['CAGR',fmt(m.cagr,true),m.cagr,insufficient.cagr || 'Compound annual growth rate'],
        ['Max drawdown',fmt(-m.maxDrawdown,true),-m.maxDrawdown,'Largest decline from a previous equity peak'],
        ['Sharpe',fmt(m.sharpe),0,insufficient.sharpe || 'Annualized return relative to volatility'],
        ['Sortino',fmt(m.sortino),0,'Return relative to downside deviation'],
        ['Profit factor',fmt(m.profitFactor),0,'Gross gains divided by gross losses'],
        ['Win rate',fmt(m.winRate,true),0,insufficient.trades || 'Share of profitable closed simulations'],
        ['Trades',m.totalTrades,0,'Simulated closed positions']
      ];
      root.innerHTML = `<div class="au-assumptions">
        <strong>${strategy.name}</strong>
        <dl><dt>Symbol</dt><dd></dd><dt>Period</dt><dd>${date(result.equity[0].time)} – ${date(result.equity.at(-1).time)}</dd>
        <dt>Initial capital</dt><dd>$${strategy.capital.initial.toLocaleString('en-US')}</dd>
        <dt>Fee / slippage</dt><dd>${strategy.costs.commissionBps} / ${strategy.costs.slippageBps} bps</dd>
        <dt>Spread</dt><dd>${strategy.costs.spreadBps} bps</dd></dl>
        <button type="button">${icon('play',15)} Run backtest</button></div>
        <section><div class="au-stats">${rows.map(([key,value,sign,hint])=>`<div title="${hint}"><span>${key}</span><b class="${sign<0?'negative':sign>0?'positive':''}">${value}</b></div>`).join('')}</div>
        <div class="au-curve-key"><b>Strategy ${fmt(m.totalReturn,true)}</b><b>Buy &amp; hold ${fmt(benchmark?.totalReturn,true)}</b><span>Historical simulation</span></div>
        <div class="au-curve" aria-label="Cumulative historical returns in percent"></div></section>`;
      root.querySelector('dd').textContent = ticker+' / 1D';
      root.querySelector('button').onclick=()=>run(ticker,true);
      root.querySelector('.au-curve-key').title = 'Daily data from '+(bars.providerMeta?.provider || 'provider')+(bars.providerMeta?.stale?' (stale)':'')+'. Next-open fills. Historical results do not predict future performance.';
      curve = createChart(root.querySelector('.au-curve'),{
        autoSize:true, layout:{background:{type:ColorType.Solid,color:css('--color-chart')},textColor:css('--color-ink-2'),fontSize:11},
        grid:{vertLines:{visible:false}, horzLines:{color:css('--grid-line')}},
        timeScale:{borderVisible:false, minBarSpacing:.01,fixLeftEdge:true,fixRightEdge:true},
        rightPriceScale:{borderVisible:false,scaleMargins:{top:.08,bottom:.08}},
        localization:{priceFormatter:value=>value.toFixed(1)+'%'}
      });
      const gold = css('--color-accent'), blue=css('--color-ice');
      const settings = {priceLineVisible:false,lastValueVisible:false,lineWidth:2};
      const series = curve.addSeries(AreaSeries,{...settings,lineColor:gold,topColor:gold+'42',bottomColor:gold+'01'});
      const reference = curve.addSeries(LineSeries,{...settings,color:blue,lineWidth:1});
      series.setData(result.equity.map(({time,equity})=>({time,value:(equity/result.initialCapital-1)*100})));
      reference.setData(result.benchmark.sameAsset.filter(p=>Number.isFinite(p.value)).map(({time,value})=>({time,value:(value/result.initialCapital-1)*100})));
      curve.timeScale().fitContent();
    } catch (e) {
      if (pending!==token) return;
      root.innerHTML = '<p class="au-empty" role="status"></p><button type="button">Retry history</button>';
      root.firstChild.textContent = 'Historical report unavailable. '+e.message;
      root.lastChild.onclick=()=>run(symbol,true);
    }
  }
  return {run};
}
