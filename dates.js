// Dates are 'YYYY-MM-DD' text and days are counted between dates, so summer time never adds or loses one.
const DAY = 86_400_000;
const utc = date => Date.parse(`${date}T00:00:00Z`);

export function validDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < '1900-01-01') return false;
  const ms = utc(value);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value; // 2026-02-30 would roll over
}

// Names only: an offset like +08:00 knows no summer time.
export function validZone(zone) {
  if (!/^[A-Za-z]/.test(zone)) return false;
  try { return !!new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch { return false; }
}

// The host does not tell a plugin the user's zone. On a PC the process has the right one; the nas container runs in UTC,
// which says nothing about the user, so assume Taiwan there until the settings form says otherwise.
export function defaultZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !zone || /^(Etc\/)?(UTC|GMT|UCT)$/.test(zone) ? 'Asia/Taipei' : zone;
}

export function today(zone, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
export const weekday = date => '日一二三四五六'[new Date(utc(date)).getUTCDay()];
