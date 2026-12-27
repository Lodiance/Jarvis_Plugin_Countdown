// countdown: how many days are left until each day (Jarvis plugin, spec 0.9).
import fs from 'node:fs';
import { servePlugin } from './plugin-kit.js';
import { load, save } from './store.js';
import { validDate, today, daysBetween, weekday } from './dates.js';

const manifest = JSON.parse(fs.readFileSync(new URL('./manifest.json', import.meta.url)));
const TITLE_MAX = 40;
const DAYS_MAX = 100;
// The host cuts `result` at 8000 characters without telling the model; the spec asks for 3000 at most (§6).
// This is for the days alone and leaves room for the rest of the result.
const LIST_MAX = 2800;

const leftText = n => (n === 0 ? '就是今天' : n > 0 ? `還有 ${n} 天` : `已過 ${-n} 天`);
const describe = (d, now) => ({ id: d.id, title: d.title, date: d.date, weekday: `週${weekday(d.date)}`, days_left: daysBetween(now, d.date) });

// The nearest first; what has passed goes last, the most recent of it first.
const sorted = (days, now) => days.map(d => describe(d, now)).sort((a, b) =>
  (a.days_left < 0) - (b.days_left < 0) || Math.abs(a.days_left) - Math.abs(b.days_left) || a.title.localeCompare(b.title, 'zh-Hant'));

function shortDate(d, now) {
  const [y, m, day] = d.date.split('-').map(Number);
  return `${y === Number(now.slice(0, 4)) ? '' : `${y}/`}${m}/${day}（${d.weekday.slice(1)}）`;
}

function cleanTitle(value) {
  const t = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw new Error('名稱不能是空的');
  if (t.length > TITLE_MAX) throw new Error(`名稱太長，最多 ${TITLE_MAX} 個字`);
  return t;
}
function cleanDate(value) {
  const d = String(value ?? '').trim();
  if (!d) throw new Error('請選一個日期');
  if (!validDate(d)) throw new Error(`看不懂日期「${d.slice(0, 40)}」，請寫成像 2026-11-26 這樣，而且要真的有這一天`);
  return d;
}
function find(data, id) {
  const d = data.days.find(x => x.id === id);
  if (!d) throw new Error('找不到這個日子，可能已經刪除了');
  return d;
}
// Also what stops the same day from being added twice when a call that looked failed is sent again.
function refuseSame(data, title, date, except) {
  if (data.days.some(d => d.id !== except && d.title === title && d.date === date)) throw new Error(`已經有「${title}」（${date}）了`);
}

const fields = d => [
  { type: 'input', name: 'title', label: '名稱', value: d?.title, placeholder: '例如 結婚紀念日', required: true, max_length: TITLE_MAX },
  { type: 'date', name: 'date', label: '日期', value: d?.date, required: true },
];

// "Today" is always taken from the request's `timezone` and never kept: the user may travel, and on the nas this process
// runs in UTC.
servePlugin({
  manifest,
  cards: {
    days(secrets, { timezone }) {
      const data = load(), now = today(timezone);
      return {
        updated_at: new Date().toISOString(),
        view: { type: 'stack', children: [
          // above the list, or a long one would scroll them out of the card
          { type: 'row', children: [
            { type: 'button', label: '新增', style: 'primary', action: { tool: 'countdown.form', input: {} } },
          ] },
          { type: 'list', empty: '還沒有倒數日，按上面的「新增」加一個', items: sorted(data.days, now).map(d => ({
            // the days first: it is what the card is for, and a long name cannot push it out
            text: `${leftText(d.days_left)}　${d.title}`,
            meta: shortDate(d, now),
            icon: d.days_left === 0 ? 'star' : 'calendar',
            tone: d.days_left < 0 ? 'muted' : d.days_left === 0 ? 'accent' : undefined,
            action: { tool: 'countdown.form', input: { id: d.id } },
          })) },
        ] },
      };
    },
  },
  tools: {
    'countdown.add'(input, secrets, { timezone }) {
      const title = cleanTitle(input.title), date = cleanDate(input.date), data = load();
      refuseSame(data, title, date);
      if (data.days.length >= DAYS_MAX) throw new Error(`最多 ${DAYS_MAX} 個倒數日，請先刪掉不要的`);
      const day = { id: `d${data.next}`, title, date }; // never used again, so an old id cannot reach a newer day
      data.next += 1;
      data.days.push(day);
      save(data);
      const added = describe(day, today(timezone));
      return { result: { added }, notice: `已新增「${title}」，${leftText(added.days_left)}` };
    },
    'countdown.list'({ query }, secrets, { timezone }) {
      const data = load(), now = today(timezone), q = String(query ?? '').trim().toLowerCase();
      const hits = sorted(data.days, now).filter(d => d.title.toLowerCase().includes(q));
      const days = [];
      let size = 0;
      for (const d of hits) {
        size += JSON.stringify(d).length + 1;
        if (size > LIST_MAX) break;
        days.push(d);
      }
      return { result: { today: now, timezone, total: hits.length, not_listed: hits.length - days.length, days } };
    },
    'countdown.form'({ id }, secrets, { timezone }) {
      if (id === undefined) {
        return { result: { form: 'add' }, view: { type: 'stack', children: [
          { type: 'text', title: true, text: '新增倒數日' },
          { type: 'form', submit: { tool: 'countdown.add', label: '新增' }, children: fields() },
        ] } };
      }
      const data = load(), d = find(data, id), day = describe(d, today(timezone));
      return { result: { form: 'update', day }, view: { type: 'stack', children: [
        { type: 'text', title: true, text: d.title },
        { type: 'text', tone: 'muted', text: leftText(day.days_left) },
        { type: 'form', submit: { tool: 'countdown.update', label: '儲存', input: { id, current_title: d.title } }, children: fields(d) },
        { type: 'divider' },
        { type: 'row', align: 'end', children: [
          { type: 'button', label: '刪除', style: 'danger', confirm: `要刪除「${d.title}」嗎？刪了不能復原。`, action: { tool: 'countdown.remove', input: { id, title: d.title } } },
        ] },
      ] } };
    },
    // `current_title` here and `title` in remove only tell the person confirming which day it is. The id decides: the
    // model's text may differ from ours (the host turns simplified characters into traditional ones).
    'countdown.update'(input, secrets, { timezone }) {
      if (input.title === undefined && input.date === undefined) throw new Error('沒有說要改什麼：請給新的名稱或日期');
      const data = load(), d = find(data, input.id), before = { title: d.title, date: d.date };
      const title = input.title === undefined ? d.title : cleanTitle(input.title);
      const date = input.date === undefined ? d.date : cleanDate(input.date);
      refuseSame(data, title, date, d.id);
      Object.assign(d, { title, date });
      save(data);
      const updated = describe(d, today(timezone));
      return { result: { before, updated }, notice: `已修改「${title}」，${leftText(updated.days_left)}` };
    },
    'countdown.remove'({ id }) {
      const data = load(), d = find(data, id);
      data.days = data.days.filter(x => x !== d);
      save(data);
      return { result: { removed: { id: d.id, title: d.title, date: d.date } }, notice: `已刪除「${d.title}」` };
    },
  },
});
