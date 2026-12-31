// Yeni dönem kuralları: Cuma haftası, 3 haftada bir bel, eski kayıtların dışarıda kalması.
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

test('başlangıç 1 Ocak 2027 Cuma, ilk tartı 8 Ocak Cuma', () => {
  const run = app();
  assert.equal(run('START_DATE'), '2027-01-01');
  assert.equal(new Date(2027, 0, 1).getDay(), 5);
  assert.equal(new Date(2027, 0, 8).getDay(), 5);
  assert.equal(run('getSuggestedMeasureDate()'), '2027-01-08');
});

test('haftalar Cuma açılır, Perşembe kapanır', () => {
  const run = app();
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-01'))`)), { start: '2027-01-01', end: '2027-01-07' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-07'))`)), { start: '2027-01-01', end: '2027-01-07' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-08'))`)), { start: '2027-01-08', end: '2027-01-14' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-12'))`)), { start: '2027-01-08', end: '2027-01-14' });
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getWeekRange('2027-01-15'))`)), { start: '2027-01-15', end: '2027-01-21' });
});

test('bel ölçümü 3 haftada bir: 22 Ocak, 12 Şubat, 5 Mart', () => {
  const run = app();
  const weeks = ['2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05', '2027-02-12', '2027-02-19', '2027-02-26', '2027-03-05'];
  const waist = weeks.filter(d => run(`shouldTrackWaist('${d}')`));
  assert.deepEqual(waist, ['2027-01-22', '2027-02-12', '2027-03-05']);
  assert.equal(run(`getNextWaistDate('2027-01-08')`), '2027-01-22');
  assert.equal(run(`getNextWaistDate('2027-01-22')`), '2027-02-12');
  // bir gün kayık tartı (Cumartesi) aynı haftaya sayılır
  assert.equal(run(`shouldTrackWaist('2027-01-23')`), true);
});

test('önceki dönemin kayıtları ve atlamaları hesaba girmez', () => {
  const run = app();
  run(`state.skippedMeasurements = [{ date: '2026-12-27', reason: 'eski' }];
       state.measurements = [{ date: '2026-12-27', weight: 103, waist: null }];
       state.sleep = [{ id: 'a', date: '2026-12-26', hours: 7 }];`);
  assert.equal(run('getSkippedMeasurements().length'), 0);
  assert.equal(run('getSuggestedMeasureDate()') >= '2027-01-08', true);
  assert.equal(run(`isTrackableActivityDate('2026-12-31')`), false);
  assert.equal(run(`isTrackableActivityDate('2027-01-01')`), true);
});

test('vitrin: varsayılan 120 → 89, profilde kayıtlı değer öncelikli', () => {
  const run = app();
  assert.equal(run('JSON.stringify(getPastJourney())'), JSON.stringify({ from: 120, to: 89, when: '1,5 yıl önce' }));
  run(`state.preferences.pastJourney = { from: 118, to: 90 }`);
  assert.equal(run('JSON.stringify(getPastJourney())'), JSON.stringify({ from: 118, to: 90, when: '1,5 yıl önce' }));
  run(`state.preferences.pastJourney = { from: 'x', to: 89 }`);
  assert.equal(run('getPastJourney().from'), 120);
});

test('uyku: 1 Ocak gecesi ile 7 Ocak gecesi 1. haftada, 8 Ocak gecesi 2. haftada', () => {
  const run = app();
  run(`state.sleep = ['2026-12-31','2027-01-01','2027-01-04','2027-01-07','2027-01-08'].map((d, i) => ({ id: 's' + i, date: d, hours: 7 }));`);
  const weeks = JSON.parse(run('JSON.stringify(getWeeklyProgressData().map(w => [w.start, w.end, w.sleep]))'));
  assert.deepEqual(weeks, [['2027-01-01', '2027-01-07', 21], ['2027-01-08', '2027-01-14', 7]]);
});

test('dönemin ilk günü "dün geceki uyku" sorulmaz', () => {
  const run = app();
  run(`today = () => '2027-01-01'; state.measurements = []; state.sleep = [];`);
  assert.notEqual(run('getTodayFocus().kind'), 'sleep');
  run(`today = () => '2027-01-02';`);
  assert.equal(run('getTodayFocus().kind'), 'sleep');
});
