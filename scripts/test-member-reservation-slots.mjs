import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { setImmediate } from 'node:timers/promises';

const html = readFileSync(new URL('../public/m.html', import.meta.url), 'utf8');
const form = html.slice(html.indexOf('let RV_OPEN='), html.indexOf('async function loadMenu()'));

function mount(now, fetch, purpose = '') {
  const elements = {}, app = {}, submitted = [];
  const context = vm.createContext({
    app, tab: 'book', sub: 'resv', data: {}, LANG: 'zh', RI: {},
    RV: { party: 2, note: '', purpose }, Date: class extends Date { static now() { return Date.parse(now); } },
    document: { getElementById: id => elements[id] ??= {}, querySelectorAll: () => [] },
    T: {
      venues: ['Cafe hours', 'Bar hours'], rvLate: md => 'Late ' + md,
      rvP: new Proxy({}, { get: (_, key) => key }), resvHint: String, partyN: String, resvOk: String,
      loading: 'Loading', noOpenSlots: 'Closed', netFail: 'Failed'
    },
    isLateBar: t => t < '03:00',
    venueOfTime: t => t < '03:00' || t >= '18:00' ? 'BAR' : t >= '09:00' && t < '17:30' ? 'CAFE' : '',
    fetch, post: async (path, body) => { submitted.push({ path, ...body }); return {}; },
    head: String, lab: String, esc: String, load() {}, toast() {}
  });
  vm.runInContext(form + '\nconst paint = bookResv; paint();', context);
  return { app, elements, submitted };
}
const response = slots => ({ ok: true, json: async () => ({ slots }) });
const click = button => ({ target: { closest: () => button } });

test('會員訂位只顯示官網 API 開放且符合品牌營業時間的時段，載入失敗可重試', async () => {
  let tries = 0;
  const { app, elements } = mount('2027-01-05T08:00:00+08:00', async () =>
    ++tries === 1 ? { ok: false } : response(['09:30', '17:30', '18:00', '00:30']));
  assert.match(app.innerHTML, /Loading/);
  assert.doesNotMatch(app.innerHTML, /data-t=/);
  await setImmediate();
  assert.match(app.innerHTML, /Failed/);
  assert.doesNotMatch(app.innerHTML, /data-t=/);
  elements.rvt.onclick(click({ id: 'rv-retry' }));
  await setImmediate();
  assert.match(app.innerHTML, /Cafe hours.*09:30.*Bar hours.*18:00.*Late 1\/6.*00:30/);
  assert.doesNotMatch(app.innerHTML, /data-t="(?:09:00|17:30)"/);
  elements.rvpu.onclick(click({ dataset: { pu: 'coffee' } }));
  assert.match(app.innerHTML, /Cafe hours.*09:30/);
  assert.doesNotMatch(app.innerHTML, /Bar hours|Late/);
});

test('會員訂位跨年凌晨查前一營業日、遵守 30 分鐘提前量、以實際日期送出', async () => {
  let url;
  const { app, elements, submitted } = mount('2027-01-01T00:30:00+08:00', async path => {
    url = path;
    return response(['19:00', '01:00', '01:30']);
  });
  await setImmediate();
  assert.equal(url, '/api/reservations/slots?date=2026-12-31');
  assert.match(app.innerHTML, /Late 1\/1.*01:30/);
  assert.doesNotMatch(app.innerHTML, /data-t="(?:19:00|01:00)"/);
  elements.rvt.onclick(click({ dataset: { t: '01:30' } }));
  await elements.rvgo.onclick();
  assert.equal(submitted[0].date, '2027-01-01');
  assert.equal(submitted[0].time, '01:30');
});

test('會員切換日期後忽略較晚返回的前一天可訂時段', async () => {
  const pending = [];
  const { app, elements } = mount('2027-01-05T08:00:00+08:00', () => new Promise(resolve => pending.push(resolve)));
  elements.rvd.onchange({ target: { value: '2027-01-06' } });
  pending[1](response([]));
  await setImmediate();
  pending[0](response(['11:00']));
  await setImmediate();
  assert.match(app.innerHTML, /Closed/);
  assert.doesNotMatch(app.innerHTML, /data-t=/);
});
