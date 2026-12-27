import {dataset} from '#services/instrument-data.js';
import {add,button,select,notice,section,format,pct,finite,trend,tone,evidence,missing,link} from './instrument-ui.js';

const groups={
  'Financial overview':'revenue yoy.revenue grossProfit operatingIncome netIncome epsDiluted yoy.epsDiluted ebitda freeCashFlow grossMargin operatingMargin netMargin roe roa roic',
  'Valuation':'pe forwardPe peg ps pb evEbitda evRevenue priceFcf earningsYield enterpriseValue marketCap',
  'Income statement':'revenue costOfRevenue grossProfit operatingExpenses researchAndDevelopmentExpenses sellingGeneralAndAdministrativeExpenses operatingIncome interestExpense incomeBeforeTax incomeTaxExpense netIncome eps epsDiluted ebitda',
  'Balance sheet':'cashAndCashEquivalents shortTermInvestments netReceivables inventory totalCurrentAssets totalAssets totalCurrentLiabilities longTermDebt totalDebt totalLiabilities totalStockholdersEquity bookValue workingCapital currentRatio quickRatio debtEquity sharesOutstanding',
  'Cash flow':'operatingCashFlow capitalExpenditure freeCashFlow netCashProvidedByInvestingActivities netCashProvidedByFinancingActivities stockBasedCompensation commonStockRepurchased dividendsPaid netChangeInCash',
  'Growth & profitability':'yoy.revenue qoq.revenue yoy.epsDiluted qoq.epsDiluted yoy.ebitda yoy.freeCashFlow grossMargin operatingMargin netMargin roe roa roic',
  'Dividends':'dividendPerShare yoy.dividendPerShare dividendYield dividendsPaid payoutRatio'
};

const labels={
  revenue:['Revenue','Sales before expenses. Calculated from gross profit plus cost of revenue when necessary.'],
  grossProfit:['Gross profit','Revenue left after direct costs.'],
  costOfRevenue:['Cost of revenue','Direct costs of the goods and services sold.'],
  operatingExpenses:['Operating expenses','Overhead, research and other operating costs.'],
  researchAndDevelopmentExpenses:['Research & development','Spending to develop products and technologies.'],
  sellingGeneralAndAdministrativeExpenses:['Selling, general & admin','Sales, administrative and corporate overhead costs.'],
  interestExpense:['Interest expense','Cost of servicing borrowed funds.'],
  incomeBeforeTax:['Pretax income','Income before income taxes.'],
  incomeTaxExpense:['Income tax','Income tax expense recorded for this period.'],
  operatingIncome:['Operating income','Profit from operating activities before interest and taxes.'],
  netIncome:['Net income','Profit after expenses, interest and taxes.'],
  eps:['Basic EPS','Earnings per weighted average common share.'],
  epsDiluted:['Diluted EPS','Per-share earnings reflecting potentially dilutive shares.'],
  ebitda:['EBITDA','Earnings before interest, tax, depreciation and amortization.'],
  freeCashFlow:['Free cash flow','Operating cash flow less capital spending.'],
  grossMargin:['Gross margin','Gross profit divided by sales.'],
  operatingMargin:['Operating margin','Operating profit divided by sales.'],
  netMargin:['Net margin','Net income divided by sales.'],
  roe:['ROE','Period earnings divided by average shareholder equity.'],
  roa:['ROA','Period earnings divided by average assets.'],
  roic:['ROIC','Tax-adjusted operating income divided by average debt plus equity less cash.'],
  pe:['Trailing P/E','Price relative to trailing earnings per share at the reporting date.'],
  forwardPe:['Forward P/E','Price relative to estimated future earnings per share.'],
  peg:['PEG','Price-to-earnings ratio relative to forecast earnings growth.'],
  ps:['Price / sales','Market value relative to revenue.'],
  pb:['Price / book','Price relative to book value per share.'],
  evEbitda:['EV / EBITDA','Enterprise value relative to EBITDA.'],
  evRevenue:['EV / revenue','Enterprise value relative to sales.'],
  priceFcf:['Price / free cash flow','Market capitalization divided by free cash flow.'],
  earningsYield:['Earnings yield','Trailing earnings divided by market value.'],
  enterpriseValue:['Enterprise value','Market value of equity plus debt and other claims, less cash.'],
  marketCap:['Market cap','Market value of outstanding equity.'],
  cashAndCashEquivalents:['Cash & equivalents','Cash and highly liquid short-term equivalents.'],
  shortTermInvestments:['Short-term investments','Investments classified as current, excluding cash.'],
  netReceivables:['Accounts receivable','Amounts customers owe, net of allowances.'],
  inventory:['Inventory','Goods and materials held for sale or production.'],
  totalCurrentAssets:['Current assets','Assets expected to turn into cash within the operating cycle.'],
  totalAssets:['Total assets','All resources recognized on the balance sheet.'],
  totalCurrentLiabilities:['Current liabilities','Obligations due within the operating cycle.'],
  longTermDebt:['Long-term debt','Borrowing due beyond the current period.'],
  totalDebt:['Total debt','Current and noncurrent debt.'],
  totalLiabilities:['Total liabilities','Total obligations on the balance sheet.'],
  totalStockholdersEquity:['Shareholders’ equity','Book equity attributable to shareholders.'],
  bookValue:['Book value','Total assets less liabilities.'],
  workingCapital:['Working capital','Current assets less current liabilities.'],
  currentRatio:['Current ratio','Current assets divided by current liabilities.'],
  quickRatio:['Quick ratio','Cash, short-term investments and receivables divided by current liabilities.'],
  debtEquity:['Debt / equity','Debt divided by shareholders’ equity.'],
  sharesOutstanding:['Shares outstanding','Shares in issue at the end of the period.'],
  operatingCashFlow:['Operating cash flow','Net cash from business operations.'],
  capitalExpenditure:['Capital expenditures','Purchases of long-lived assets, shown as a cash outflow.'],
  netCashProvidedByInvestingActivities:['Investing cash flow','Net cash from investing activities.'],
  netCashProvidedByFinancingActivities:['Financing cash flow','Net cash from raising and returning capital.'],
  stockBasedCompensation:['Stock compensation','Share-based pay recognized for the period.'],
  commonStockRepurchased:['Share repurchases','Cash outflows to buy back shares.'],
  dividendsPaid:['Dividends paid','Cash outflows for dividend payments.'],
  netChangeInCash:['Change in cash','Net increase or decrease in cash during the period.'],
  dividendPerShare:['Dividend / share','Dividends per common share for the period.'],
  dividendYield:['Dividend yield','Annual dividends per share divided by the share price.'],
  payoutRatio:['Payout ratio','Cash dividends paid divided by net income.']
};
const percentages=new Set('grossMargin operatingMargin netMargin roe roa roic earningsYield payoutRatio dividendYield'.split(' '));

export function describe(key) {
  const [field,comparison]=key.split('.').reverse();
  const [name,hint]=labels[field];
  const label=comparison?name+(comparison==='yoy'?' YoY':' QoQ'):name;
  return {field,label,comparison,hint:comparison
    ?'Change from the same period '+(comparison==='yoy'?'a year ago.':'one quarter ago.')+' Uses the absolute prior value as denominator.':hint,
    read:row=>comparison?row[comparison]?.[field]:row[field],
    display:v=>comparison||percentages.has(field)?pct(finite(v)?v*100:null,!!comparison):format(v)};
}

export function mountStatements(host,symbol,refreshInitial=false) {
  const controls=add(host,'div',null,'inst-controls');
  let period='annual',query='',revision=0,records=[],selected=new Set(),pending=false;
  const search=add(controls,'input');
  search.type='search'; search.placeholder='Find a metric';
  search.setAttribute('aria-label','Search financial metrics');
  const periods=select(controls,'Reporting period',[['annual','Annual'],['quarterly','Quarterly'],['ttm','TTM']],period,v=>{
    period=v;
    load();
  });
  const meta=add(host,'div');
  const chart=add(host,'div',null,'inst-custom');
  const output=add(host,'div');
  search.oninput=()=>{query=search.value.trim().toLowerCase();if(!pending) render();};

  function plot(){
    chart.replaceChildren();
    for(const key of selected) {
      const metric=describe(key);
      const block=section(chart,metric.label);
      button(block.firstChild,'×',()=>{selected.delete(key);render();},'Remove '+metric.label+' chart');
      const dates=records.slice().reverse();
      const values=dates.map(metric.read);
      const viewport=add(block,'div',null,'inst-plot');
      const panel=add(viewport,'div');
      panel.style.setProperty('--period-count',dates.length);
      if(trend(panel,values,metric.label)) {
        const points=add(panel,'div',null,'inst-periods');
        dates.forEach((entry,i)=>{
          const point=add(points,'span',metric.display(values[i]));
          point.title=entry.date;
          add(point,'small',entry.date.slice(0,7));
        });
      } else notice(block,'unavailable','Two reported periods are needed to draw this metric.');
    }
  }
  function render(){
    plot(); output.replaceChildren();
    if(!records.length) return;
    const rows=records;
    for(const [group,list] of Object.entries(groups)) {
      const keys=list.split(' ').filter(key=>period==='quarterly'||!key.startsWith('qoq.'))
        .filter(key=>[key,describe(key).label,group,describe(key).hint].join(' ').toLowerCase().includes(query));
      if(!keys.length) continue;
      const slot=section(output,group);
      const wrapper=add(slot,'div',null,'inst-table inst-ledger');
      wrapper.tabIndex=0;
      wrapper.setAttribute('aria-label',group+' history');
      const grid=add(wrapper,'table');
      const row=grid.createTHead().insertRow();
      add(row,'th','Metric').scope='col';
      for(const entry of rows) {
        const th=add(row,'th',entry.date);
        th.scope='col';
        th.title=entry.reportedDate?'Filed '+entry.reportedDate:entry.period;
        if(entry.url) link(th,' ↗',entry.url);
      }
      const body=grid.createTBody();
      for(const key of keys) {
        const metric=describe(key);
        const r=body.insertRow();
        const th=add(r,'th');
        th.scope='row';
        const toggle=button(th,metric.label,()=>{
          if(selected.has(key)) selected.delete(key);
          else selected.add(key);
          host.querySelectorAll('button[data-metric]').forEach(b=>b.setAttribute('aria-pressed',String(selected.has(b.dataset.metric))));
          plot();
          if(selected.has(key)) chart.scrollIntoView({block:'nearest'});
        },'Chart '+metric.label);
        toggle.dataset.metric=key;
        toggle.setAttribute('aria-pressed',String(selected.has(key)));
        toggle.title=metric.hint+' Select to toggle chart.';
        const help=add(th,'details',null,'inst-definition');
        add(help,'summary','?').setAttribute('aria-label','Explain '+metric.label);
        add(help,'p',metric.hint);
        trend(th,rows.map(metric.read).reverse(),metric.label+' history',true);
        for(const entry of rows) {
          const value=metric.read(entry);
          const calculated=entry.calculated?.includes(metric.field)||metric.comparison;
          const estimate=entry.estimates?.includes(metric.field);
          const cell=r.insertCell();
          const source=entry.fieldSources?.[metric.field] || entry;
          cell.textContent=metric.display(value);
          cell.title=finite(value)?[source.provider,source.reportedDate||entry.date,
            estimate?'Estimate':calculated?'Calculated':'Reported',value.toLocaleString('en-US',{maximumFractionDigits:6})].join(' · ')
            :'Unavailable for this reporting period';
          if(finite(value) && (estimate||calculated)) add(cell,'sup',estimate?'E':'*');
          const yoy=entry.yoy?.[metric.field];
          if(!metric.comparison && finite(yoy)) add(cell,'small',pct(yoy*100,true),tone(yoy)).title='Year-over-year change';
        }
      }
    }
    if(!output.children.length) notice(output,'empty','No matching metrics. Try a shorter search.');
  }
  async function load(refresh=false){
    const id=++revision;
    pending=true;
    meta.replaceChildren();chart.replaceChildren();output.replaceChildren();
    notice(meta,'loading');
    const data=await dataset(symbol,'statements',{period,refresh});
    if(id!==revision) return;
    pending=false;
    records=data.rows||[];
    meta.replaceChildren();
    search.disabled=!records.length;
    search.title=search.disabled?'No reports available for this period':'';
    if(data.status!=='ok') {
      if(['unsupported','empty'].includes(data.status)) notice(meta,data.status);
    } else {
      const currency=[...new Set(records.map(r=>r.reportedCurrency).filter(Boolean))].join(' / ');
      add(meta,'p',[currency,period==='ttm'?'Trailing 12 months · balances at period end':periods.selectedOptions[0].textContent,
        'YoY below each value'].filter(Boolean).join(' · '));
      add(meta,'small','Select metrics to chart · * Calculated · E Estimate · '+missing+' Unavailable');
    }
    evidence(meta,data);
    render();
  }
  load(refreshInitial);
  return ()=>load(true);
}
