// Formatting helpers for the quantitative research workspace.
//
// Every formatter is total. A missing, non-finite or undefined number renders
// as an em dash, never as zero: the research engine returns `null` for a
// statistic it could not compute, and "0.00%" would be a fabricated result.
//
// `escapeHtml` is applied to every value that originates from market data or
// from an HTTP error body before it reaches an innerHTML template.

export const DASH = '—';

const toNumber = value => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** True when the value can be rendered as a number (not null/undefined/NaN). */
export function isNumber(value) {
  return toNumber(value) !== null;
}

/** The numeric value, or null when it is absent or not finite. */
export function numberOrNull(value) {
  return toNumber(value);
}

export function formatNumber(value, { digits = 2, fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  return number.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatCompact(value, { fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  return number.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
}

export function formatInteger(value, { fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  return Math.round(number).toLocaleString('en-US');
}

/** Ratios such as 0.3879 -> "38.79%". */
export function formatPercent(value, { digits = 2, signed = false, fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  const text = `${(number * 100).toFixed(digits)}%`;
  return signed && number > 0 ? `+${text}` : text;
}

/** Signed ratio with an explicit sign, for deltas. */
export function formatDelta(value, { digits = 2, fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  const sign = number > 0 ? '+' : number < 0 ? '−' : '';
  return `${sign}${Math.abs(number * 100).toFixed(digits)}%`;
}

export function formatRatio(value, { digits = 2, fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  return number.toFixed(digits);
}

export function formatSignedRatio(value, { digits = 2, fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  const sign = number > 0 ? '+' : '';
  return `${sign}${number.toFixed(digits)}`;
}

/** Total returns arrive as ratios: 13.0857 -> "13.09x". */
export function formatMultiple(value, { digits = 2, fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  const sign = number < 0 ? '−' : '';
  return `${sign}${Math.abs(number).toFixed(digits)}x`;
}

export function formatMoney(value, { fallback = DASH, maximumFractionDigits = 0 } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  return number.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits });
}

/** p-values keep their own scale and never read as a percentage. */
export function formatPValue(value, { fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  if (number < 0.001) return '< 0.001';
  return number.toFixed(3);
}

export function formatDate(seconds, { fallback = DASH } = {}) {
  const number = toNumber(seconds);
  if (number === null) return fallback;
  return new Date(number * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatMonth(seconds, { fallback = DASH } = {}) {
  const number = toNumber(seconds);
  if (number === null) return fallback;
  return new Date(number * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'short' });
}

export function formatDateTime(seconds, { fallback = DASH } = {}) {
  const number = toNumber(seconds);
  if (number === null) return fallback;
  return new Date(number * 1000).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function formatBars(count, { fallback = DASH } = {}) {
  const number = toNumber(count);
  if (number === null) return fallback;
  return `${Math.round(number).toLocaleString('en-US')} bars`;
}

export function formatHash(hash, { length = 12, fallback = DASH } = {}) {
  if (typeof hash !== 'string' || !hash.length) return fallback;
  return hash.length > length ? `${hash.slice(0, length)}…` : hash;
}

/** Positive / negative / neutral class for a signed value. */
export function tone(value) {
  const number = toNumber(value);
  if (number === null || number === 0) return '';
  return number > 0 ? 'positive' : 'negative';
}

export function clamp(value, min, max) {
  const number = toNumber(value);
  if (number === null) return min;
  return Math.min(max, Math.max(min, number));
}

// The replacement table is assembled from character codes so that the literal
// ampersand-entity sequences can never be mangled by a transport that decodes
// HTML entities inside source files.
const HTML_ESCAPES = [
  [38, 'amp'],
  [60, 'lt'],
  [62, 'gt'],
  [34, 'quot'],
  [39, '#39'],
].map(([code, name]) => [String.fromCharCode(code), `${String.fromCharCode(38)}${name};`]);

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  for (const [character, entity] of HTML_ESCAPES) text = text.split(character).join(entity);
  return text;
}

/** Comma separated list, truncated with a visible remainder count. */
export function formatList(items, { max = 3, fallback = DASH } = {}) {
  if (!Array.isArray(items) || !items.length) return fallback;
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')} +${items.length - max} more`;
}

/** A short label for a null-strategy / simulation result. */
export function formatIterations(value, { fallback = DASH } = {}) {
  const number = toNumber(value);
  if (number === null) return fallback;
  return `${Math.round(number).toLocaleString('en-US')} iterations`;
}
