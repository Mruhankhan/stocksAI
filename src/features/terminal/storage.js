function read(key, fallback) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    return data ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be unavailable in private contexts. */ }
}
export function loadDrawings() { return read('stocksai.drawings', []); }
export function saveDrawings(drawings) { write('stocksai.drawings', drawings); }
export function loadAlerts() { return read('stocksai.alerts', []); }
export function saveAlerts(alerts) { write('stocksai.alerts', alerts); }
export function loadBacktestSettings() { return read('stocksai.backtest', {}); }
export function saveBacktestSettings(settings) { write('stocksai.backtest', settings); }
export function loadWatchlistSymbols() { return read('stocksai.watchlist', null); }
export function saveWatchlistSymbols(symbols) { write('stocksai.watchlist', symbols); }
