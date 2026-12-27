// One in-flight request per symbol / dataset, shared by the dock and news drawer.
const cache = new Map();
export function dataset(symbol, resource, {asset='', period='', topic='', refresh=false}={}) {
  if(!asset && ['fund','holdings','sectors'].includes(resource)) asset='etf';
  const params = new URLSearchParams();
  for (const [key,value] of Object.entries({symbol,asset,period,topic})) if (value) params.set(key,value);
  const key = resource + '?' + params;
  const prior = cache.get(key);
  if (prior && (prior.pending || (!refresh && prior.until > Date.now()))) return prior.promise;
  const entry = {pending:true};
  const path = '/api/instrument/' + key + (refresh ? '&refresh=true' : '');
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),25000);
  entry.promise = fetch(path,{cache:'no-store', signal:controller.signal})
    .then(async response=>{
      if (!response.ok) throw Error();
      const data=await response.json();
      if (!Object.hasOwn(statusText,data.status) || !Array.isArray(data.rows) ||
          (data.status==='ok' && !data.rows.length)) throw Error();
      return data;
    }).catch(error=>({status:error.name==='AbortError'?'timeout':'unavailable',rows:[]}))
    .then(data=>{
      clearTimeout(timeout);
      entry.pending=false;
      entry.until=Date.now()+(data.status==='ok'?300000:60000);
      return data;
    });
  if(cache.size>=160) cache.delete(cache.keys().next().value);
  cache.set(key,entry);
  return entry.promise;
}

export const statusText={
  ok:'Available',loading:'Loading…',empty:'No matching records in this feed.',
  unconfigured:'No authorized source configured for this dataset.',
  unsupported:'This dataset does not apply to the selected instrument.',
  restricted:'Source access is restricted.',unavailable:'Data unavailable from the current sources.',
  timeout:'The source did not respond in time.',rate_limited:'Source rate limit reached. Try again later.'
};

export function exposures(data) {
  const rows=data?.rows?.[0]?.sectorsList ?? data?.rows ?? [];
  return rows.map(row=>[row.industry || row.sector || row.name,parseFloat(row.exposure ?? row.weightPercentage ?? row.weight)])
    .filter(([name,value])=>name && Number.isFinite(value) && value>0);
}

export async function fundSectors(symbol,refresh=false) {
  const fund=await dataset(symbol,'fund',{refresh});
  if(exposures(fund).length) return fund;
  return dataset(symbol,'sectors',{refresh});
}
