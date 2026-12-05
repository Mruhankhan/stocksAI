// Client for the quantitative research API (`/api/research/*`).
//
// The research engine is a separate backend concern with its own lifecycle:
// the routes may not be mounted yet, the provider chain may be down, or a
// request may be invalid. Each of those cases is surfaced as a typed error so
// the UI can render an explicit state instead of an empty panel.
//
// Nothing in this module invents data. When an endpoint is unavailable the
// caller receives a `ResearchApiError` with `kind: 'missing'` and the panel
// shows a "backend dependency not ready" block.

export const RESEARCH_BASE = '/api/research';

export const RESEARCH_ENDPOINTS = {
  capabilities: `${RESEARCH_BASE}/capabilities`,
  schema: `${RESEARCH_BASE}/schema`,
  history: `${RESEARCH_BASE}/history`,
  experiment: `${RESEARCH_BASE}/experiment`,
  experiments: `${RESEARCH_BASE}/experiments`,
  experimentById: id => `${RESEARCH_BASE}/experiments/${encodeURIComponent(id)}`,
  reproduce: `${RESEARCH_BASE}/reproduce`,
};

/** Error kinds the UI distinguishes. */
export const ERROR_KINDS = {
  missing: 'missing',
  invalid: 'invalid',
  unavailable: 'unavailable',
  server: 'server',
  network: 'network',
};

export class ResearchApiError extends Error {
  constructor(message, { kind = ERROR_KINDS.server, status = 0, endpoint = '', detail = '' } = {}) {
    super(message);
    this.name = 'ResearchApiError';
    this.kind = kind;
    this.status = status;
    this.endpoint = endpoint;
    this.detail = detail;
  }
}

function kindForStatus(status) {
  if (status === 404) return ERROR_KINDS.missing;
  if (status === 400 || status === 422) return ERROR_KINDS.invalid;
  if (status === 502 || status === 503 || status === 504) return ERROR_KINDS.unavailable;
  return ERROR_KINDS.server;
}

function detailFrom(payload) {
  if (typeof payload?.detail === 'string') return payload.detail;
  if (Array.isArray(payload?.detail)) {
    return payload.detail.map(item => item?.msg || item?.message).filter(Boolean).join('; ');
  }
  if (typeof payload?.error?.message === 'string') return payload.error.message;
  return '';
}

async function request(url, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ResearchApiError('The research backend could not be reached.', {
      kind: ERROR_KINDS.network,
      endpoint: url,
    });
  }
  const text = await response.text();
  let payload = null;
  if (text) {
    try { payload = JSON.parse(text); } catch { payload = null; }
  }
  if (!response.ok) {
    const detail = detailFrom(payload);
    throw new ResearchApiError(detail || `Research request failed (HTTP ${response.status}).`, {
      kind: kindForStatus(response.status),
      status: response.status,
      endpoint: url,
      detail,
    });
  }
  if (payload === null) {
    throw new ResearchApiError('The research backend returned a response that is not valid JSON.', {
      kind: ERROR_KINDS.server,
      status: response.status,
      endpoint: url,
    });
  }
  return payload;
}

/** Engine capabilities, assumptions and limitations. Null when not mounted. */
export async function fetchCapabilities(signal) {
  return request(RESEARCH_ENDPOINTS.capabilities, { signal });
}

/** Machine readable request/response contract summary. */
export async function fetchSchema(signal) {
  return request(RESEARCH_ENDPOINTS.schema, { signal });
}

/** Real historical daily candles plus their provenance. */
export async function fetchHistory({ symbol, start, end, asOf, maxBars = 5000, includeCandles = false } = {}, signal) {
  const params = new URLSearchParams();
  if (symbol) params.set('symbol', symbol);
  if (start) params.set('start', start);
  if (end) params.set('end', end);
  if (asOf) params.set('asOf', asOf);
  params.set('maxBars', String(maxBars));
  params.set('includeCandles', includeCandles ? 'true' : 'false');
  return request(`${RESEARCH_ENDPOINTS.history}?${params.toString()}`, { signal });
}

/** Run a research experiment and return the reproducible record. */
export async function runExperiment(payload, { signal } = {}) {
  return request(RESEARCH_ENDPOINTS.experiment, { method: 'POST', body: payload, signal });
}

/** Stored experiment summaries (id, symbols, seed, result hash). */
export async function listExperiments(signal) {
  return request(RESEARCH_ENDPOINTS.experiments, { signal });
}

/** One stored experiment record in full. */
export async function fetchExperiment(experimentId, signal) {
  return request(RESEARCH_ENDPOINTS.experimentById(experimentId), { signal });
}

/** Re-run a stored experiment and compare the data and result hashes. */
export async function reproduceExperiment(experimentId, signal) {
  return request(RESEARCH_ENDPOINTS.reproduce, { method: 'POST', body: { experimentId }, signal });
}

/** True when the failure means "the backend route does not exist yet". */
export function isMissingEndpoint(error) {
  return error?.kind === ERROR_KINDS.missing;
}

/** True when the failure means "the market data provider chain failed". */
export function isDataUnavailable(error) {
  return error?.kind === ERROR_KINDS.unavailable;
}
