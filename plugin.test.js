// Runs this plugin the way the Jarvis host does (its own process, a key, a data folder) and calls its
// endpoints. Needs only Node: `npm test` in this folder. The SDK's `check`
// goes further and checks the cards against the component rules.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { today, daysBetween, weekday, validDate } from './dates.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(here, 'manifest.json'), 'utf8'));
const KEY = 'test-key';
const HOME = 'Asia/Taipei';
let proc, base, dataDir, zone = HOME; // zone: where the user is, as the host says with every request

const call = (route, body, key = KEY) => fetch(base + route, {
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'x-plugin-key': key, 'x-plugin-timezone': zone, 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `${manifest.id}-test-`));
  const port = await new Promise(resolve => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [path.join(here, 'plugin.js')], { env: { PORT: String(port), PLUGIN_KEY: KEY, DATA_DIR: dataDir, SystemRoot: process.env.SystemRoot ?? '' }, stdio: ['ignore', 'inherit', 'inherit'] });
  for (let i = 0; i < 50; i++) {
    try { if ((await call('/health')).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('plugin did not start');
});

after(() => { proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

// Calls a tool the way the host does: POST /tools/<name>, or over MCP when the manifest has `mcp` (spec 0.7).
// Gives { ok: true, result, ...the fields for the screen } or { ok: false, error }.
const MCP_VERSION = '2026-07-28';
async function tool(name, input) {
  if (!manifest.mcp) {
    const r = await call(`/tools/${name}`, input);
    const body = await r.json();
    return r.ok ? { ok: true, ...body } : { ok: false, error: body.error };
  }
  const short = name.slice(manifest.id.length + 1);
  const r = await fetch(base + manifest.mcp, {
    method: 'POST',
    headers: { 'x-plugin-key': KEY, 'x-plugin-timezone': zone, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': MCP_VERSION, 'mcp-method': 'tools/call', 'mcp-name': short },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: short, arguments: input, _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} } } }),
  });
  const { result, error } = await r.json();
  if (error) return { ok: false, error: error.message };
  if (result.isError) return { ok: false, error: result.content[0]?.text };
  return { ok: true, result: result.structuredContent ?? null, ...result._meta?.['jarvis/result'] };
}

test('refuses requests without the key', async () => {
  assert.equal((await call('/manifest', undefined, 'wrong')).status, 401);
});

test('serves its manifest', async () => {
  assert.deepEqual(await (await call('/manifest')).json(), manifest);
});

const FILE = () => path.join(dataDir, 'countdown.json');
const ok = async (name, input) => { const r = await tool(`countdown.${name}`, input); assert.ok(r.ok, r.error); return r; };
const fails = async (name, input, why) => { const r = await tool(`countdown.${name}`, input); assert.equal(r.ok, false); assert.match(r.error, why); };
const card = async () => (await (await call('/cards/days')).json()).view;
const items = async () => (await card()).children.find(c => c.type === 'list').items;
const inDays = n => new Date(Date.parse(`${today(zone)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => { zone = HOME; fs.writeFileSync(FILE(), JSON.stringify({ next: 1, days: [] })); });

test('today depends on the time zone, not on the process', () => {
  const at = new Date('2026-12-31T16:30:00Z');
  assert.equal(today('Asia/Taipei', at), '2027-01-01');
  assert.equal(today('UTC', at), '2026-12-31');
  assert.equal(today('America/New_York', at), '2026-12-31');
});

test('days are counted between dates, across years, leap days and summer time', () => {
  assert.equal(daysBetween('2026-12-27', '2027-01-08'), 12);
  assert.equal(daysBetween('2028-02-28', '2028-03-01'), 2);
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2);
  assert.equal(daysBetween('2026-12-27', '2026-12-26'), -1);
  assert.equal(weekday('2026-12-27'), '日');
});

test('dates that do not exist are refused', () => {
  for (const d of ['2026-02-30', '2027-02-29', '2026-13-01', '0202-01-01', '2026/01/01', '', '明天']) assert.equal(validDate(d), false, d);
  assert.ok(validDate('2028-02-29'));
});

test('works before anything was saved', async () => {
  fs.rmSync(FILE());
  assert.deepEqual(await items(), []);
  assert.equal((await ok('add', { title: '第一個', date: inDays(1) })).result.added.id, 'd1');
});

test('the card shows how many days are left, the nearest first and the past last', async () => {
  for (const [title, n] of [['很久以前', -30], ['下個月', 30], ['昨天', -1], ['今天', 0], ['明天', 1]]) await ok('add', { title, date: inDays(n) });
  const list = await items();
  assert.deepEqual(list.map(i => i.text.split('　')[1]), ['今天', '明天', '下個月', '昨天', '很久以前']);
  assert.deepEqual(list.map(i => i.text.split('　')[0]), ['就是今天', '還有 1 天', '還有 30 天', '已過 1 天', '已過 30 天']);
});

test('the form a card item opens changes and deletes that day', async () => {
  await ok('add', { title: '考試', date: inDays(5) });
  const { action } = (await items())[0];
  const { view } = await tool(action.tool, action.input);
  const form = view.children.find(c => c.type === 'form');
  assert.deepEqual(form.children.map(c => c.value), ['考試', inDays(5)]);
  const r = await tool(form.submit.tool, { ...form.submit.input, title: '期末考', date: inDays(6) });
  assert.equal(r.result.updated.days_left, 6);
  assert.equal(r.result.before.title, '考試');
  assert.equal((await items())[0].text, '還有 6 天　期末考');
  const { action: del } = view.children.find(c => c.type === 'row').children[0];
  assert.ok((await tool(del.tool, del.input)).ok);
  assert.deepEqual(await items(), []);
});

test('the form without an id adds a day', async () => {
  const { view } = await ok('form', {});
  const form = view.children.find(c => c.type === 'form');
  assert.equal(form.submit.tool, 'countdown.add');
  assert.deepEqual(form.children.map(c => c.name), ['title', 'date']);
});

test('an update changes only what it is given', async () => {
  await ok('add', { title: '旅行', date: inDays(10) });
  await ok('update', { id: 'd1', date: inDays(11) });
  await ok('update', { id: 'd1', title: '日本旅行' });
  const [d] = (await ok('list', {})).result.days;
  assert.deepEqual([d.title, d.date, d.days_left], ['日本旅行', inDays(11), 11]);
  await fails('update', { id: 'd1' }, /沒有說要改什麼/);
});

test('the id decides which day, even when the name given with it differs', async () => {
  await ok('add', { title: '台北', date: inDays(1) });
  assert.equal((await ok('remove', { id: 'd1', title: '臺北' })).result.removed.title, '台北');
});

test('bad input is an error a person can read, and changes nothing', async () => {
  await ok('add', { title: '生日', date: inDays(3) });
  const before = fs.readFileSync(FILE(), 'utf8');
  await fails('add', { title: '  ', date: inDays(1) }, /名稱不能是空的/);
  await fails('add', { title: 'x'.repeat(41), date: inDays(1) }, /太長/);
  await fails('add', { title: 'x' }, /請選一個日期/);
  await fails('add', { title: 'x', date: '2026-02-30' }, /看不懂日期/);
  await fails('add', { title: ' 生日 ', date: inDays(3) }, /已經有/);
  await fails('update', { id: 'd1', title: '' }, /名稱不能是空的/);
  await fails('update', { id: 'd9', title: 'x' }, /找不到/);
  await fails('remove', { title: '生日' }, /找不到/);
  assert.equal(fs.readFileSync(FILE(), 'utf8'), before);
});

test('an id is never used again', async () => {
  await ok('add', { title: 'a', date: inDays(1) });
  await ok('remove', { id: 'd1' });
  assert.equal((await ok('add', { title: 'b', date: inDays(1) })).result.added.id, 'd2');
});

test('list finds by name, and says how many it left out when there are too many', async () => {
  for (let i = 1; i <= 100; i++) await ok('add', { title: `${i} `.padEnd(40, '字'), date: inDays(i) });
  await fails('add', { title: '第 101 個', date: inDays(1) }, /最多 100 個/);
  const { result } = await ok('list', {});
  assert.ok(JSON.stringify(result).length <= 3000);
  assert.ok(result.not_listed > 0);
  assert.equal(result.days.length + result.not_listed, 100);
  assert.equal((await ok('list', { query: '100 字' })).result.days[0].days_left, 100);
});

// 25 hours apart, so at any moment these two are on different days.
const EAST = 'Pacific/Kiritimati', WEST = 'Pacific/Pago_Pago';

test('today is where the user is at each request, for the card and every tool that counts days', async () => {
  zone = EAST;
  const date = today(EAST), later = daysBetween(today(WEST), date);
  assert.ok(later > 0);
  assert.equal((await ok('add', { title: '到達', date })).result.added.days_left, 0);
  const counted = async () => {
    const { result } = await ok('list', {});
    assert.deepEqual([result.timezone, result.today], [zone, today(zone)]);
    return [(await items())[0].text.split('　')[0], result.days[0].days_left, (await ok('form', { id: 'd1' })).result.day.days_left,
      (await ok('update', { id: 'd1', current_title: '到達', date })).result.updated.days_left];
  };
  assert.deepEqual(await counted(), ['就是今天', 0, 0, 0]);
  zone = WEST; // the user has moved; nothing was restarted or saved
  assert.deepEqual(await counted(), [`還有 ${later} 天`, later, later, later]);
});

test('a file from 0.1.0 still works: its time zone is not used, and is left for going back', async () => {
  fs.writeFileSync(FILE(), JSON.stringify({ timezone: WEST, next: 2, days: [{ id: 'd1', title: '舊的', date: today(EAST) }] }));
  zone = EAST;
  assert.equal((await items())[0].text, '就是今天　舊的');
  assert.equal((await ok('add', { title: '新的', date: today(EAST) })).result.added.id, 'd2');
  const saved = JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  assert.deepEqual([saved.timezone, saved.days.length], [WEST, 2]);
});

test('a damaged file is reported and never overwritten', async () => {
  fs.writeFileSync(FILE(), '{"days":[{"id"');
  assert.equal((await call('/cards/days')).status, 500);
  await fails('add', { title: 'x', date: inDays(1) }, /資料檔壞了/);
  assert.equal(fs.readFileSync(FILE(), 'utf8'), '{"days":[{"id"');
});
