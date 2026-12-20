// Yeni dönem kuralları: Pazar haftası, 3 haftada bir bel, eski kayıtların dışarıda kalması.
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

test('başlangıç 20 Aralık Pazar, ilk tartı 27 Aralık Pazar', () => {
  const run = app();
  assert.equal(run('START_DATE'), '2026-12-20');
  assert.equal(new Date(2026, 11, 20).getDay(), 0);
  assert.equal(new Date(2026, 11, 27).getDay(), 0);
  assert.equal(run('getSuggestedMeasureDate()'), '2026-12-27');
});

test('haftalar Pazar açılır, Cumartesi kapanır', () => {
  const run = app();
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-20'))`)), { start: '2026-12-20', end: '2026-12-26' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-26'))`)), { start: '2026-12-20', end: '2026-12-26' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2026-12-27'))`)), { start: '2026-12-27', end: '2027-01-02' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-01'))`)), { start: '2026-12-27', end: '2027-01-02' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-03'))`)), { start: '2027-01-03', end: '2027-01-09' });
});

test('bel ölçümü 3 haftada bir: 10 Ocak, 31 Ocak, 21 Şubat', () => {
  const run = app();
  const weeks = ['2026-12-27', '2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31', '2027-02-07', '2027-02-14', '2027-02-21'];
  const waist = weeks.filter(d => run(`shouldTrackWaist('${d}')`));
  assert.deepEqual(waist, ['2027-01-10', '2027-01-31', '2027-02-21']);
  assert.equal(run(`getNextWaistDate('2026-12-27')`), '2027-01-10');
  assert.equal(run(`getNextWaistDate('2027-01-10')`), '2027-01-31');
  // bir gün kayık tartı (Pazartesi) aynı haftaya sayılır
  assert.equal(run(`shouldTrackWaist('2027-01-11')`), true);
});

test('önceki dönemin kayıtları ve atlamaları hesaba girmez', () => {
  const run = app();
  run(`state.skippedMeasurements = [{ date: '2026-12-17', reason: 'eski' }];
       state.measurements = [{ date: '2026-12-17', weight: 100.7, waist: null }];
       state.sleep = [{ id: 'a', date: '2026-12-16', hours: 7 }];`);
  assert.equal(run('getSkippedMeasurements().length'), 0);
  assert.equal(run('getSuggestedMeasureDate()') >= '2026-12-27', true);
  assert.equal(run(`isTrackableActivityDate('2026-12-19')`), false);
  assert.equal(run(`isTrackableActivityDate('2026-12-20')`), true);
});

test('vitrin: varsayılan 120 → 89, profilde kayıtlı değer öncelikli', () => {
  const run = app();
  assert.equal(run('JSON.stringify(getPastJourney())'), JSON.stringify({ from: 120, to: 89, when: '1,5 yıl önce' }));
  run(`state.preferences.pastJourney = { from: 118, to: 90 }`);
  assert.equal(run('JSON.stringify(getPastJourney())'), JSON.stringify({ from: 118, to: 90, when: '1,5 yıl önce' }));
  run(`state.preferences.pastJourney = { from: 'x', to: 89 }`);
  assert.equal(run('getPastJourney().from'), 120);
});

test('uyku: 20 Aralık gecesi ile 26 Aralık gecesi 1. haftada, 27 Aralık gecesi 2. haftada', () => {
  const run = app();
  run(`state.sleep = ['2026-12-19','2026-12-20','2026-12-23','2026-12-26','2026-12-27'].map((d, i) => ({ id: 's' + i, date: d, hours: 7 }));`);
  const weeks = JSON.parse(run('JSON.stringify(getWeeklyProgressData().map(w => [w.start, w.end, w.sleep]))'));
  assert.deepEqual(weeks, [['2026-12-20', '2026-12-26', 21], ['2026-12-27', '2027-01-02', 7]]);
});

test('dönemin ilk günü "dün geceki uyku" sorulmaz', () => {
  const run = app();
  run(`today = () => '2026-12-20'; state.measurements = []; state.sleep = [];`);
  assert.notEqual(run('getTodayFocus().kind'), 'sleep');
  run(`today = () => '2026-12-21';`);
  assert.equal(run('getTodayFocus().kind'), 'sleep');
});
