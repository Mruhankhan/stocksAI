export const sectors = [
  ['XLK','Information Technology'],['XLY','Consumer Discretionary'],['XLC','Communication Services'],
  ['XLV','Health Care'],['XLF','Financials'],['XLE','Energy'],['XLI','Industrials'],['XLU','Utilities'],
  ['XLB','Materials'],['XLRE','Real Estate'],['XLP','Consumer Staples']
];

// Proxies are metadata only. Quotes and charts always use the same provider symbol.
function instrument(display, chart, proxy, label = display) {
  return {display, chart, proxy, label};
}
export const categories = {
  Indices: [
    instrument('SPX','^GSPC','SPY','S&P 500'), instrument('NDX','^NDX','QQQ','Nasdaq 100'),
    instrument('DJI','^DJI','DIA','Dow 30'), instrument('RUT','^RUT','IWM','Russell 2000'),
    instrument('VIX','^VIX',null)
  ],
  Sectors: sectors.map(([symbol,name])=>instrument(symbol,symbol,null,name)),
  Commodities: [
    instrument('GC1!','GC=F','GLD','Gold'), instrument('SI1!','SI=F','SLV','Silver'),
    instrument('CL1!','CL=F','USO','WTI crude'), instrument('NG1!','NG=F','UNG','Natural gas')
  ],
  FX: [instrument('DXY','DX-Y.NYB','UUP'),instrument('EURUSD','EURUSD=X','FXE'),
    instrument('USDJPY','JPY=X','FXY'),instrument('GBPUSD','GBPUSD=X','FXB')]
};
const aliases = new Map([...categories.Commodities,...categories.FX].map(i=>[i.display,i.chart]));
export function resolveSymbol(value) {
  const raw=String(value || '').trim().toUpperCase();
  return aliases.get(raw) ?? raw.replace(/[^A-Z0-9.^=-]/g,'').slice(0,20);
}
export function instrumentType(symbol,quote) {
  symbol=resolveSymbol(symbol);
  if (symbol.startsWith('^') || symbol==='DX-Y.NYB') return 'index';
  if (symbol.endsWith('=F')) return 'future';
  if (symbol.endsWith('=X')) return 'forex';
  if (/^[A-Z0-9]{2,10}-(USD|EUR|USDT|BTC)$/.test(symbol)) return 'crypto';
  if (['SPY','QQQ','SMH','DIA','IWM',...sectors.map(([id])=>id)].includes(symbol)) return 'etf';
  const type=(quote?.instrument_type || '').toUpperCase();
  if (type==='ETF') return 'etf';
  if (type==='INDEX') return 'index';
  if (type==='CRYPTOCURRENCY' || type==='CRYPTO') return 'crypto';
  if (type==='CURRENCY' || type==='FOREX') return 'forex';
  if (type==='FUTURE') return 'future';
  if (type==='COMMODITY') return 'commodity';
  if (type==='EQUITY' || type==='STOCK') return 'stock';
  return type ? 'other' : 'unknown';
}
