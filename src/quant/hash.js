// Deterministic fingerprints so a backtest can be identified and re-run:
// configHash  = SHA-256 of the canonical strategy JSON (keys sorted)
// dataHash    = SHA-256 of the candle tuples used (prices to 8 significant digits)
// runId       = first 16 hex chars of SHA-256(configHash + dataHash + engine version)

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(Number(value.toPrecision(12))) : 'null';
  return JSON.stringify(value ?? null);
}

export async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function fingerprint(strategy, candles, engineVersion) {
  const data = candles.map(candle => [candle.time, +candle.open.toPrecision(8), +candle.high.toPrecision(8), +candle.low.toPrecision(8), +candle.close.toPrecision(8), Math.round(candle.volume || 0)].join(',')).join(';');
  const configHash = await sha256(canonical(strategy));
  const dataHash = await sha256(data);
  const runId = (await sha256(`${configHash}:${dataHash}:${engineVersion}`)).slice(0, 16);
  return { configHash, dataHash, runId };
}
