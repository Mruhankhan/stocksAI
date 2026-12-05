// Calendar helpers for US equity data. Every session/day/month boundary in the
// quant engine is computed in America/New_York so intraday bars after 20:00
// New York time (00:00 UTC in winter) still belong to the right trading day.

const NY = 'America/New_York';
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: NY, year: 'numeric', month: '2-digit', day: '2-digit' });
const weekdayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: NY, weekday: 'short' });
const cache = new Map();

/** 'YYYY-MM-DD' trading date in New York for a unix time in seconds. */
export function nyDate(seconds) {
  // DST changes on the hour, so one cache slot per UTC hour is exact.
  const hour = Math.floor(seconds / 3600);
  let value = cache.get(hour);
  if (value === undefined) {
    value = dateFormatter.format(new Date(hour * 3600 * 1000));
    if (cache.size > 200000) cache.clear();
    cache.set(hour, value);
  }
  return value;
}

export const nyMonth = seconds => nyDate(seconds).slice(0, 7);
export const nyYear = seconds => Number(nyDate(seconds).slice(0, 4));

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 0 = Sunday … 6 = Saturday, in New York. */
export function nyWeekday(seconds) {
  return WEEKDAYS.indexOf(weekdayFormatter.format(new Date(seconds * 1000)));
}
export const WEEKDAY_NAMES = WEEKDAYS;

/** Seconds since the epoch for a 'YYYY-MM-DD' date at 00:00 UTC. */
export function dateToSeconds(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 1000;
  return Number.isFinite(time) ? time : null;
}

export const SECONDS_PER_DAY = 86400;
export const DAYS_PER_YEAR = 365.25;

const clockFormatter = new Intl.DateTimeFormat('en-US', { timeZone: NY, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/**
 * Regular US equity session (Mon–Fri 09:30–16:00 New York). Exchange
 * holidays and half-days are NOT known here; callers label this as an
 * approximation.
 */
export function isRegularSession(seconds) {
  const weekday = nyWeekday(seconds);
  if (weekday === 0 || weekday === 6) return false;
  const [hour, minute] = clockFormatter.format(new Date(seconds * 1000)).split(':').map(Number);
  const minutes = hour * 60 + minute;
  return minutes >= 570 && minutes < 960;
}
