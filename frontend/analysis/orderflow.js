/**
 * Order-flow analytics derived ONLY from OHLCV candles.
 *
 * Data honesty contract (see docs/PHASE2_REPORT.md):
 * - Every number produced here is an ESTIMATE computed from the displayed
 *   candles. Without a bid/ask or tick provider it is impossible to know the
 *   aggressor side, the order book, or individual trades.
 * - `estimateCandleDelta` splits a candle's volume between "aggressive buy"
 *   and "aggressive sell" using the close position inside the high-low range.
 *   This is a well-known OHLCV approximation, NOT measured bid/ask volume.
 * - Capabilities that need real microstructure data (Level 2 depth, trade
 *   tape, aggressor classification, large-trade detection) are intentionally
 *   NOT implemented here. The UI must consult `capabilities` from the
 *   provider envelope and show "unavailable" instead of estimates.
 */

/** Split one candle's volume into estimated buy/sell volume.
 * buyRatio is the close's position in the high-low range (0..1).
 * A zero-range candle (rare) splits evenly. Returns null for invalid candles. */
export function estimateCandleDelta(candle) {
  const volume = Number(candle?.volume);
  const { open, high, low, close } = candle || {};
  if (![open, high, low, close, volume].every(Number.isFinite) || volume < 0) return null;
  const range = high - low;
  const buyRatio = range > 0 ? (close - low) / range : 0.5;
  const clamped = Math.min(1, Math.max(0, buyRatio));
  return {
    time: candle.time,
    volume,
    buyVolume: volume * clamped,
    sellVolume: volume * (1 - clamped),
    delta: volume * (2 * clamped - 1),
  };
}

/** Cumulative delta series: running sum of estimated candle deltas. */
export function cumulativeDeltaSeries(candles) {
  let total = 0;
  const series = [];
  for (const candle of candles) {
    const estimate = estimateCandleDelta(candle);
    if (!estimate) continue;
    total += estimate.delta;
    series.push({ time: candle.time, delta: estimate.delta, cumulative: total });
  }
  return series;
}

/** Aggregate aggression summary over a candle window. */
export function aggressionSummary(candles) {
  let buy = 0;
  let sell = 0;
  let strongest = null;
  let streak = 0;
  let maxBuyStreak = 0;
  let maxSellStreak = 0;
  for (const candle of candles) {
    const estimate = estimateCandleDelta(candle);
    if (!estimate) continue;
    buy += estimate.buyVolume;
    sell += estimate.sellVolume;
    if (estimate.delta >= 0) { streak = streak >= 0 ? streak + 1 : 1; maxBuyStreak = Math.max(maxBuyStreak, streak); }
    else { streak = streak <= 0 ? streak - 1 : -1; maxSellStreak = Math.max(maxSellStreak, -streak); }
    if (!strongest || Math.abs(estimate.delta) > Math.abs(strongest.delta)) strongest = estimate;
  }
  const total = buy + sell;
  return {
    buyVolume: buy,
    sellVolume: sell,
    totalVolume: total,
    delta: buy - sell,
    buyRatio: total > 0 ? buy / total : null,
    maxConsecutiveBuyCandles: maxBuyStreak,
    maxConsecutiveSellCandles: maxSellStreak,
    strongestCandle: strongest,
    isEstimate: true,
    method: 'close-position-in-range volume split from OHLCV',
  };
}

/** Build a volume-at-price profile from OHLCV candles.
 * Each candle's volume is spread uniformly across its high-low range
 * (standard TPO-style approximation used when tick data is unavailable). */
export function buildVolumeProfile(candles, bucketCount = 24) {
  const valid = (candles || []).filter(candle => [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) && Number(candle.volume) >= 0 && candle.high >= candle.low);
  if (!valid.length || !Number.isInteger(bucketCount) || bucketCount < 1) return null;
  const max = Math.max(...valid.map(candle => candle.high));
  const min = Math.min(...valid.map(candle => candle.low));
  if (!(max > min)) {
    // Degenerate flat range: everything falls into a single bucket.
    const total = valid.reduce((sum, candle) => sum + candle.volume, 0);
    return {
      bins: [{ low: min, high: max, mid: min, volume: total, buyVolume: total / 2, sellVolume: total / 2 }],
      poc: { low: min, high: max, mid: min, volume: total },
      valueArea: { high: max, low: min, volumeShare: 1 },
      totalVolume: total,
      bucketCount: 1,
      isEstimate: true,
    };
  }
  const step = (max - min) / bucketCount;
  const bins = Array.from({ length: bucketCount }, (_, index) => ({
    low: min + index * step,
    high: min + (index + 1) * step,
    mid: min + (index + 0.5) * step,
    volume: 0,
    buyVolume: 0,
    sellVolume: 0,
  }));
  for (const candle of valid) {
    const estimate = estimateCandleDelta(candle);
    if (!estimate) continue;
    const first = Math.min(bucketCount - 1, Math.max(0, Math.floor((candle.low - min) / step)));
    const last = Math.min(bucketCount - 1, Math.max(0, Math.floor((candle.high - min) / step)));
    const span = last - first + 1;
    const perBin = estimate.volume / span;
    const buyShare = estimate.volume > 0 ? estimate.buyVolume / estimate.volume : 0;
    for (let index = first; index <= last; index += 1) {
      bins[index].volume += perBin;
      bins[index].buyVolume += perBin * buyShare;
      bins[index].sellVolume += perBin * (1 - buyShare);
    }
  }
  const totalVolume = bins.reduce((sum, bin) => sum + bin.volume, 0);
  const pocBin = bins.reduce((best, bin) => (bin.volume > best.volume ? bin : best), bins[0]);
  // Value area: expand from POC until 70% of volume is covered.
  let covered = pocBin.volume;
  let lowIndex = bins.indexOf(pocBin);
  let highIndex = lowIndex;
  while (covered < totalVolume * 0.7 && (lowIndex > 0 || highIndex < bins.length - 1)) {
    const below = lowIndex > 0 ? bins[lowIndex - 1].volume : -1;
    const above = highIndex < bins.length - 1 ? bins[highIndex + 1].volume : -1;
    if (above >= below) { highIndex += 1; covered += Math.max(0, above); }
    else { lowIndex -= 1; covered += Math.max(0, below); }
  }
  return {
    bins,
    poc: pocBin,
    valueArea: { low: bins[lowIndex].low, high: bins[highIndex].high, volumeShare: totalVolume ? covered / totalVolume : 0 },
    totalVolume,
    bucketCount,
    isEstimate: true,
    method: 'uniform high-low spread of candle volume (no tick data)',
  };
}

/** High-volume and low-volume nodes: liquidity concentration from the profile. */
export function liquidityNodes(profile) {
  if (!profile?.bins?.length) return [];
  const volumes = profile.bins.map(bin => bin.volume);
  const sorted = [...volumes].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return profile.bins.map((bin, index) => {
    const left = volumes[index - 1] ?? 0;
    const right = volumes[index + 1] ?? 0;
    const localAverage = (left + right) / 2 || 0;
    const kind = bin.volume > median && bin.volume >= localAverage
      ? 'high-volume node'
      : bin.volume < median && bin.volume <= localAverage
        ? 'low-volume node'
        : null;
    return {
      price: bin.mid,
      low: bin.low,
      high: bin.high,
      volume: bin.volume,
      share: profile.totalVolume ? bin.volume / profile.totalVolume : 0,
      kind,
    };
  }).filter(node => node.kind);
}

/** Per-bin buy/sell imbalance classification from the estimated split. */
export function volumeImbalance(profile, { strong = 0.7 } = {}) {
  if (!profile?.bins?.length) return [];
  return profile.bins.map(bin => {
    const total = bin.buyVolume + bin.sellVolume;
    const ratio = total > 0 ? bin.buyVolume / total : 0.5;
    return {
      price: bin.mid,
      low: bin.low,
      high: bin.high,
      buyVolume: bin.buyVolume,
      sellVolume: bin.sellVolume,
      buyRatio: ratio,
      classification: ratio >= strong ? 'buy-imbalanced' : ratio <= 1 - strong ? 'sell-imbalanced' : 'balanced',
    };
  });
}

/** Footprint-style grid: estimated buy/sell volume per price bucket per candle.
 * Returns rows (price buckets, high first) × columns (most recent `count` candles). */
export function footprintGrid(candles, { bucketCount = 12, count = 20 } = {}) {
  const window = (candles || []).slice(-count);
  const profile = buildVolumeProfile(window, bucketCount);
  if (!profile) return null;
  const step = (profile.bins[0].high - profile.bins[0].low);
  const columns = window.map(candle => {
    const estimate = estimateCandleDelta(candle);
    const cells = profile.bins.map(bin => ({ price: bin.mid, buyVolume: 0, sellVolume: 0, volume: 0 }));
    if (estimate && estimate.volume > 0 && candle.high > candle.low) {
      const first = Math.min(bucketCount - 1, Math.max(0, Math.floor((candle.low - profile.bins[0].low) / step)));
      const last = Math.min(bucketCount - 1, Math.max(0, Math.floor((candle.high - profile.bins[0].low) / step)));
      const span = last - first + 1;
      for (let index = first; index <= last; index += 1) {
        cells[index].volume = estimate.volume / span;
        cells[index].buyVolume = estimate.volume / span * (estimate.buyVolume / estimate.volume);
        cells[index].sellVolume = cells[index].volume - cells[index].buyVolume;
      }
    }
    return { time: candle.time, close: candle.close, cells };
  });
  return {
    prices: profile.bins.map(bin => bin.mid).reverse(),
    columns,
    pocPrice: profile.poc.mid,
    isEstimate: true,
  };
}
