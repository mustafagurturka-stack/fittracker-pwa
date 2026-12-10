// Yeni dönem kuralları: Perşembe haftası, 3 haftada bir bel, eski kayıtların dışarıda kalması.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../scripts/app.js', import.meta.url), 'utf8').replace(/\ninit\(\);\s*$/, '\n');
function app() {
  const noop = () => {};
  const element = new Proxy({}, { get: (_, key) => (key === 'classList' ? { add: noop, remove: noop, toggle: noop } : noop) });
  const store = new Map();
  const ctx = {
    console: { log: noop, warn: noop, error: noop },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, createElement: () => element, documentElement: { setAttribute: noop }, body: { appendChild: noop }, hidden: false },
    navigator: { onLine: false },
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval, clearInterval, confirm: () => true, alert: noop, prompt: () => null, addEventListener: noop,
    supabase: { createClient: () => ({ auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: null } }) } }) },
    Uint8Array, Date, Promise, JSON, Math, Intl, Set, Map,
  };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(source, ctx);
  vm.runInContext(`renderAll = () => {}; state.onboarded = true;`, ctx);
  return code => vm.runInContext(code, ctx);
}

test('başlangıç 10 Aralık Perşembe, ilk tartı 17 Aralık Perşembe', () => {
  const run = app();
  assert.equal(run('START_DATE'), '2026-12-10');
  assert.equal(new Date(2026, 11, 10).getDay(), 4);
  assert.equal(run('getSuggestedMeasureDate()'), '2026-12-17');
});

test('haftalar Perşembe açılır, Çarşamba kapanır', () => {
  const run = app();
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-10'))`)), { start: '2026-12-10', end: '2026-12-16' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-16'))`)), { start: '2026-12-10', end: '2026-12-16' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-17'))`)), { start: '2026-12-17', end: '2026-12-23' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-22'))`)), { start: '2026-12-17', end: '2026-12-23' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-01'))`)), { start: '2026-12-31', end: '2027-01-06' });
});

test('bel ölçümü 3 haftada bir: 31 Aralık, 21 Ocak, 11 Şubat', () => {
  const run = app();
  const weeks = ['2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28', '2027-02-04', '2027-02-11'];
  const waist = weeks.filter(d => run(`shouldTrackWaist('${d}')`));
  assert.deepEqual(waist, ['2026-12-31', '2027-01-21', '2027-02-11']);
  assert.equal(run(`getNextWaistDate('2026-12-17')`), '2026-12-31');
  assert.equal(run(`getNextWaistDate('2026-12-31')`), '2027-01-21');
  // bir gün kayık tartı (Cuma) aynı haftaya sayılır
  assert.equal(run(`shouldTrackWaist('2027-01-01')`), true);
});

test('önceki dönemin kayıtları ve atlamaları hesaba girmez', () => {
  const run = app();
  run(`state.skippedMeasurements = [{ date: '2026-12-06', reason: 'eski' }];
       state.measurements = [{ date: '2026-11-29', weight: 101, waist: null }];
       state.sleep = [{ id: 'a', date: '2026-12-01', hours: 7 }];`);
  assert.equal(run('getSkippedMeasurements().length'), 0);
  assert.equal(run('getSuggestedMeasureDate()') >= '2026-12-17', true);
  assert.equal(run(`isTrackableActivityDate('2026-12-01')`), false);
  assert.equal(run(`isTrackableActivityDate('2026-12-10')`), true);
});

test('vitrin: varsayılan 120 → 89, profilde kayıtlı değer öncelikli', () => {
  const run = app();
  assert.equal(run('JSON.stringify(getPastJourney())'), JSON.stringify({ from: 120, to: 89, when: '1,5 yıl önce' }));
  run(`state.preferences.pastJourney = { from: 118, to: 90 }`);
  assert.equal(run('JSON.stringify(getPastJourney())'), JSON.stringify({ from: 118, to: 90, when: '1,5 yıl önce' }));
  run(`state.preferences.pastJourney = { from: 'x', to: 89 }`);
  assert.equal(run('getPastJourney().from'), 120);
});

test('uyku: 10 Aralık gecesi ile 16 Aralık gecesi 1. haftada, 17 Aralık gecesi 2. haftada', () => {
  const run = app();
  run(`state.sleep = ['2026-12-09','2026-12-10','2026-12-13','2026-12-16','2026-12-17'].map((d, i) => ({ id: 's' + i, date: d, hours: 7 }));`);
  const weeks = JSON.parse(run('JSON.stringify(getWeeklyProgressData().map(w => [w.start, w.end, w.sleep]))'));
  assert.deepEqual(weeks, [['2026-12-10', '2026-12-16', 21], ['2026-12-17', '2026-12-23', 7]]);
});

test('dönemin ilk günü "dün geceki uyku" sorulmaz', () => {
  const run = app();
  run(`today = () => '2026-12-10'; state.measurements = []; state.sleep = [];`);
  assert.notEqual(run('getTodayFocus().kind'), 'sleep');
  run(`today = () => '2026-12-11';`);
  assert.equal(run('getTodayFocus().kind'), 'sleep');
});
