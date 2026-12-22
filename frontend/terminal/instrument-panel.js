import {exposures, statusText} from '#services/instrument-data.js';

const titles={
  profile:'Company profile',fund:'Fund overview',ratios:'Valuation · TTM',income:'Income statement',
  balance:'Balance sheet',cash:'Cash flow',holdings:'Top holdings',sectors:'Sector allocation',
  news:'Recent coverage',earnings:'Earnings',dividends:'Dividends',splits:'Splits'
};
const statements={
  income:{revenue:'Revenue',grossProfit:'Gross profit',operatingIncome:'Operating income',netIncome:'Net income',eps:'EPS'},
  balance:{totalAssets:'Assets',totalLiabilities:'Liabilities',totalDebt:'Debt',totalStockholdersEquity:'Equity'},
  cash:{operatingCashFlow:'Operating cash flow',capitalExpenditure:'Capital expenditure',freeCashFlow:'Free cash flow'}
};
function add(parent,tag,text) {
  const node=document.createElement(tag);
  if(text!=null) node.textContent=text;
  parent.append(node);
  return node;
}
const format=value=>typeof value==='number'?value.toLocaleString('en-US',{notation:Math.abs(value)>=1e6?'compact':'standard',maximumFractionDigits:4}):value||'—';
const percent=v=>Number.isFinite(parseFloat(v))?format(parseFloat(v))+'%':'—';
function safeUrl(raw) {
  try {const url=new URL(raw); if(url.protocol==='https:') return url.href;} catch {}
}
function table(slot,rows) {
  const wrapper=add(slot,'div');
  wrapper.className='inst-table';
  const grid=add(wrapper,'table');
  for(const values of rows) {
    const row=grid.insertRow();
    for(const value of values) row.insertCell().textContent=format(value);
  }
}
function donut(slot,data) {
  const slices=exposures(data);
  if(!slices.length) return add(slot,'p','Allocation unavailable');
  const ring=add(slot,'div');
  ring.className='inst-donut';
  let edge=0;
  const stops=slices.map(([name,weight],i)=>{
    const color=['var(--color-accent)','var(--color-ice)','var(--color-positive)','var(--color-copper)'][i] || 'hsl('+(i*137%360)+' 50% 60%)';
    const row=add(slot,'div',name+' · '+percent(weight));
    row.style.borderLeft='4px solid '+color;
    row.style.paddingLeft='6px';
    const start=edge;
    edge+=weight;
    return color+' '+start+'% '+edge+'%';
  });
  ring.style.background='conic-gradient('+stops.join(',')+',var(--color-rule) '+edge+'% 100%)';
}
export function renderDataset(slot,key,data,type) {
  slot.replaceChildren();
  const fund=type==='etf';
  const heading=add(slot,'h4',fund&&key==='dividends'?'Distributions':titles[key]);
  if(data.status!=='ok') return add(slot,'p',statusText[data.status] || statusText.unavailable);
  const {rows,provider}=data;
  const item=rows[0];
  add(heading,'small',provider);
  if(key==='profile'||key==='fund') {
    const logo=safeUrl(item.logo || item.image);
    if(logo) {
      const img=add(slot,'img');
      img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();img.src=logo;
    }
    add(slot,'strong',item.companyName || item.name || item.etfCompany);
    add(slot,'p',item.description || 'Description unavailable');
    table(slot,fund?[
      ['Issuer',item.etfCompany || item.fundFamily],['AUM',item.assetsUnderManagement ?? item.aum],
      ['NAV',item.nav],['Expense ratio',percent(item.expenseRatio)],['Currency',item.navCurrency || item.currency]
    ]:[['Market cap',item.marketCap],['Currency',item.currency],['Industry',item.industry || item.finnhubIndustry]]);
  } else if(key==='news') {
    for(const row of rows.slice(0,12)) {
      const url=safeUrl(row.url);
      const card=add(slot,url?'a':'div');
      card.className='inst-news';
      if(url) {card.href=url;card.target='_blank';card.rel='noopener noreferrer';}
      add(card,'small',[row.coverage,row.source || row.publisher || row.site,row.publishedDate || (row.datetime?new Date(row.datetime*1000).toLocaleString():'')].filter(Boolean).join(' · '));
      add(card,'strong',row.title || row.headline);
    }
  } else if(key==='ratios') {
    table(slot,[['P/E',item.peTTM ?? item.priceToEarningsRatioTTM],['P/B',item.pbQuarterly ?? item.priceToBookRatioTTM],['P/S',item.psTTM ?? item.priceToSalesRatioTTM],['EPS',item.epsTTM]]);
  } else if(statements[key]) {
    add(slot,'small',item.reportedCurrency);
    table(slot,[['Year',...rows.map(row=>row.fiscalYear || row.date)],...Object.entries(statements[key]).map(([field,label])=>[label,...rows.map(row=>row[field])])]);
  } else if(key==='holdings') {
    table(slot,rows.map(row=>[row.asset || row.symbol,row.name,percent(row.weightPercentage ?? row.weight)]));
  } else if(key==='sectors') donut(slot,data);
  else {
    for(const row of rows.slice(0,10)) {
      const block=add(slot,'div');
      block.className='inst-event';
      add(block,'time',row.date || row.exDate || 'Date unavailable');
      const value=key==='earnings'?'EPS '+format(row.epsActual)+' · Est. '+format(row.epsEstimated ?? row.epsEstimate):
        key==='splits'?format(row.numerator ?? row.toFactor)+' for '+format(row.denominator ?? row.fromFactor):
        format(row.dividend ?? row.amount)+' per share '+(row.currency || '');
      add(block,'span',value);
    }
  }
}
