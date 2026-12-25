// Browser persistence for the backtesting terminal (localStorage).
// Strategies and experiment summaries are small JSON documents; candles are
// never stored — experiments keep their data fingerprint and are re-run from
// the provider. Paper-trading state lives in frontend/lib/quant/paper.js.
const KEYS = {
  strategies: 'stocksai.bt.strategies.v1',
  draft: 'stocksai.bt.draft.v1',
  experiments: 'stocksai.bt.experiments.v1',
  replays: 'stocksai.bt.replays.v1',
  ui: 'stocksai.bt.ui.v1',
};
const MAX_EXPERIMENTS = 40;
const MAX_REPLAYS = 20;

function read(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

const uid = prefix => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const loadDraft = () => read(KEYS.draft, null);
export const saveDraft = strategy => write(KEYS.draft, strategy);

export const listStrategies = () => read(KEYS.strategies, []);
export function saveStrategy(strategy) {
  const all = listStrategies();
  const now = new Date().toISOString();
  const id = strategy.id || uid('strat');
  const record = { ...strategy, id, updatedAt: now, createdAt: strategy.createdAt || now };
  const index = all.findIndex(item => item.id === id);
  if (index >= 0) all[index] = record; else all.unshift(record);
  write(KEYS.strategies, all);
  return record;
}
export function duplicateStrategy(id) {
  const source = listStrategies().find(item => item.id === id);
  if (!source) return null;
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = source;
  return saveStrategy({ ...rest, name: `${source.name} (copy)` });
}
export function deleteStrategy(id) {
  write(KEYS.strategies, listStrategies().filter(item => item.id !== id));
}

export const listExperiments = () => read(KEYS.experiments, []);
export function saveExperiment(experiment) {
  const all = listExperiments().filter(item => item.runId !== experiment.runId);
  all.unshift(experiment);
  write(KEYS.experiments, all.slice(0, MAX_EXPERIMENTS));
  return experiment;
}
export function deleteExperiment(runId) {
  write(KEYS.experiments, listExperiments().filter(item => item.runId !== runId));
}

export const listReplays = () => read(KEYS.replays, []);
export function saveReplay(session) {
  const all = listReplays().filter(item => item.id !== session.id);
  all.unshift(session);
  write(KEYS.replays, all.slice(0, MAX_REPLAYS));
}
export function deleteReplay(id) {
  write(KEYS.replays, listReplays().filter(item => item.id !== id));
}

export const loadUi = () => read(KEYS.ui, {});
export const saveUi = ui => write(KEYS.ui, ui);

/** Downsample a {time,value} series to at most `max` points for storage. */
export function downsample(points, max = 300) {
  if (points.length <= max) return points;
  const step = points.length / max;
  const out = [];
  for (let index = 0; index < max; index += 1) out.push(points[Math.floor(index * step)]);
  out.push(points.at(-1));
  return out;
}
