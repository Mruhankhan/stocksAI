const cache = new Map();
export function dataset(symbol,resource) {
  const key = symbol+'/'+resource;
  const prior=cache.get(key);
  if (prior?.until>Date.now()) return prior.promise;
  const entry={until:Infinity};
  entry.promise=fetch('/api/instrument/'+resource+'?symbol='+encodeURIComponent(symbol))
    .then(async response=>{
      if(!response.ok) throw Error();
      const result=await response.json();
      if (!result.status || (result.status==='ok' && !result.rows?.length)) throw Error();
      return result;
    }).catch(()=>({status:'unavailable'})).then(result=>{
      entry.until=Date.now()+(result.status==='ok'?300000:60000);
      return result;
    });
  cache.set(key,entry);
  return entry.promise;
}
export const statusText={
  loading:'Loading…',unconfigured:'Provider not configured for display',unsupported:'Unsupported instrument',
  restricted:'Provider plan does not include this dataset',unavailable:'Data unavailable',
  rate_limited:'Provider rate limit reached. Try again later.'
};

export function exposures(data) {
  const rows=data?.rows?.[0]?.sectorsList ?? data?.rows ?? [];
  return rows.map(row=>[row.industry || row.sector || row.name,parseFloat(row.exposure ?? row.weightPercentage ?? row.weight)])
    .filter(([name,value])=>name && Number.isFinite(value) && value>0);
}

export async function fundSectors(symbol) {
  const fund=await dataset(symbol,'fund');
  if(exposures(fund).length) return fund;
  return dataset(symbol,'sectors');
}

export async function fundNews(symbol) {
  const [news,holdings]=await Promise.all([dataset(symbol,'news'),dataset(symbol,'holdings')]);
  const top=holdings.rows?.[0]?.asset || holdings.rows?.[0]?.symbol;
  if (!top || top===symbol || !/^[A-Z0-9.-]+$/.test(top)) return news;
  const coverage=await dataset(top,'news');
  if (!coverage.rows?.length) return news;
  const articles=new Map();
  for(const [ticker,feed] of [[symbol,news],[top,coverage]]) {
    for(const row of (feed.rows || []).slice(0,6)) {
      const id=row.url || row.title || row.headline;
      if(!articles.has(id)) articles.set(id,{...row,coverage:ticker});
    }
  }
  return {status:'ok',provider:[...new Set([news.provider,coverage.provider].filter(Boolean))].join(' / '),rows:[...articles.values()]};
}
