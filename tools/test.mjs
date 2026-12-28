// Checks the board against a local fake API, in the installed Chrome: node tools/test.mjs
import http from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openChrome, sleep } from './chrome.mjs';

const app = new URL('../app/', import.meta.url);
const inc = (n, extra = {}) => ({ id: `INC-${n}`, service: 'auth', region: 'eu-west', summary: `fault ${n}`, severity: 'sev2', openedAt: '2026-11-02T03:03:00.000Z', ...extra });
let state;
const reset = () => { state = { incidents: [inc(3), inc(2, { summary: '<img src=x onerror=boom()>' }), inc(1)], calls: [], acks: [], delay: 0, fail: false, failAck: false }; };
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  const json = (status, body) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(body)); };
  if (u.pathname === '/api/incidents') {
    state.calls.push(Date.now());
    if (state.delay) await sleep(state.delay);
    return state.fail ? json(500, {}) : json(200, { updatedAt: '', incidents: state.incidents, cursor: `c${state.calls.length}` });
  }
  if (u.pathname === '/api/ack') {
    if (state.failAck) return json(500, {});
    state.acks.push({ id: u.searchParams.get('id'), cursor: u.searchParams.get('cursor') });
    return json(200, { id: u.searchParams.get('id'), ackedAt: '', receipt: 'r' });
  }
  if (u.pathname === '/config.js') { r.writeHead(200, { 'content-type': types.js }); return r.end("export const API = location.origin + '/api'; export const SESSION = 's';"); }
  const name = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
  if (!/^[a-z]+\.(html|js|css)$/.test(name)) { r.writeHead(404); return r.end(); }
  try { const body = readFileSync(new URL(name, app)); r.writeHead(200, { 'content-type': types[name.split('.')[1]] }); r.end(body); } catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failed = 0;
const check = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (got ${JSON.stringify(got)})`}`); };
const q = (id) => `document.querySelector('[data-testid="${id}"]')`;
const ids = "[...document.querySelectorAll('[data-testid=incident-row]')].map((r) => r.dataset.id).join()";
const button = (id) => `(() => { const b = document.querySelector('[data-id="${id}"] [data-testid=ack]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`;
const out = fileURLToPath(new URL('../out/', import.meta.url));
mkdirSync(out, { recursive: true });

const page = await openChrome({ lang: 'de-DE', timezone: 'Europe/Berlin' });
try {
  reset();
  state.delay = 700;
  await page.open(url);
  await page.until(`!!${q('loader')}`);
  check('R3 loader shows before the first answer', await page.run(`!${q('loader')}.hidden && !${ids.replace('.join()', '.length')}`));
  await page.until(`document.readyState === 'complete' && !${q('loader')}`);
  check('R3 loader is gone once the incidents are on screen, and no empty note', (await page.run(`!${q('loader')}`)) && (await page.run(ids)) !== '' && (await page.run(`!${q('empty')}`)));
  state.delay = 0;
  check('R1 rows are in the API order', (await page.run(ids)) === 'INC-3,INC-2,INC-1', await page.run(ids));
  check('summary is shown as text, not HTML', await page.run("!document.querySelector('.what img')"));
  check('R5 Berlin time, day first', (await page.run("document.querySelector('time').textContent")) === '02/11 04:03', await page.run("document.querySelector('time').textContent"));
  check('R5 datetime keeps the UTC value', (await page.run("document.querySelector('time').getAttribute('datetime')")) === '2026-11-02T03:03:00.000Z');

  await page.click(...(await page.run(button('INC-2'))));
  check('R2 ack marks that row', await page.until("document.querySelector('[data-id=INC-2] [data-testid=acked]')?.textContent === 'Acked'"));
  check('R2 only that incident was acked, with the latest cursor', state.acks.length === 1 && state.acks[0].id === 'INC-2' && /^c\d+$/.test(state.acks[0].cursor), state.acks);

  await page.run("window.stayed = document.querySelector('[data-id=INC-1]'); 0");
  const places = "JSON.stringify([...document.querySelectorAll('[data-testid=incident-row]')].map((r) => [r.dataset.id, r.getBoundingClientRect().top]))";
  const still = await page.run(places);
  check('no bar while nothing is new', await page.run(`!${q('new-bar')}`));
  const aim = await page.run(button('INC-1'));
  state.incidents = [inc(4), ...state.incidents];
  check('R1 R4 a new incident shows as "1 new" without a reload', await page.until(`${q('new-bar')}?.textContent === '1 new'`, 3500));
  check('R1 no row moved when the bar came', (await page.run(places)) === still, await page.run(places));
  state.incidents = [inc(5), ...state.incidents];
  check('R1 the bar counts up to "2 new"', await page.until(`${q('new-bar')}?.textContent === '2 new'`, 3500));
  await page.click(...aim);
  check('R2 a click aimed before the arrivals acks the incident aimed at', (await page.until("!!document.querySelector('[data-id=INC-1] [data-testid=acked]')")) && state.acks.at(-1).id === 'INC-1' && state.acks.length === 2, state.acks);
  check('R1 no row moved after the ack', (await page.run(places)) === still, await page.run(places));
  await page.click(...(await page.run(`(() => { const b = ${q('new-bar')}.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`)));
  check('R1 a click on the bar brings them in at the top, newest first', (await page.run(ids)) === 'INC-5,INC-4,INC-3,INC-2,INC-1', await page.run(ids));
  check('the bar is gone after the click', (await page.run(`!${q('new-bar')}`)) && (await sleep(2300), await page.run(`!${q('new-bar')}`)));
  check('rows on screen are kept, and the acked marks survive', await page.run("window.stayed === document.querySelector('[data-id=INC-1]') && document.querySelectorAll('[data-testid=acked]').length === 2"));
  const settled = await page.run(places);
  state.calls = [];
  await sleep(8300);
  const gaps = state.calls.slice(1).map((t, i) => t - state.calls[i]);
  check('R4 refresh every 2 seconds', gaps.length >= 3 && gaps.every((g) => g > 1850 && g < 2250), gaps);

  state.failAck = true;
  await page.click(...(await page.run(button('INC-3'))));
  check('a failed ack does not mark the row', (await page.until("document.querySelector('[data-id=INC-3] button')?.textContent.includes('retry')")) && !(await page.run("!!document.querySelector('[data-id=INC-3] [data-testid=acked]')")));
  state.fail = true;
  check('a failed refresh is said on the page, no row moves', (await page.until("!document.querySelector('.problem').hidden", 3500)) && (await page.run(places)) === settled, await page.run(places));
  state.fail = false;
  await page.until("document.querySelector('.problem').hidden", 3500);
  state.delay = 60000; // one answer that never comes in time
  check('an answer that hangs is said on the page', await page.until("!document.querySelector('.problem').hidden", 11500));
  state.delay = 0; // the request after it may hang too, until it is aborted
  check('and the board goes on refreshing after it', await page.until("document.querySelector('.problem').hidden", 11500));
  state.calls = [];
  await page.run("document.dispatchEvent(new Event('visibilitychange')); 0");
  await sleep(150);
  check('coming back to the tab refreshes at once', state.calls.length === 1, state.calls.length);
  state.incidents = [];
  await page.open(url);
  check('empty state shows when there are no incidents', await page.until(`!!${q('empty')} && !${q('loader')}`, 3500));
  state.incidents = [inc(1)];
  check('the first incident on an empty board shows at once, without a bar', (await page.until(`${ids} === 'INC-1'`, 3500)) && (await page.run(`!${q('empty')} && !${q('new-bar')}`)));
  check('R6 build name in head and footer match', await page.run(`document.querySelector('meta[name=build]').content === ${q('build-sha')}.textContent`));

  const t = (l, z) => page.run(`import('/time.js').then((m) => m.localTime('2026-11-02T03:03:00.000Z', '${l}', '${z}').replace(/\\s/g, ' '))`);
  for (const [l, z, want] of [['en-NZ', 'Pacific/Auckland', /^02\/11 0?4:03 pm$/i], ['pl-PL', 'Europe/Warsaw', /^02\/11 04:03$/], ['hu-HU', 'Europe/Budapest', /^02\/11 0?4:03$/], ['lt', 'Europe/Vilnius', /^02\/11 05:03$/], ['en-US', 'America/New_York', /^11\/01 10:03 PM$/]]) {
    const got = await t(l, z);
    check(`R5 ${l} in ${z}: ${got}`, want.test(got), got);
  }
  check('no script errors', !page.errors.length, page.errors);

  for (const [name, width, height, mobile] of [['desktop', 1100, 720, false], ['phone', 390, 844, true]]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
    reset();
    await page.open(url);
    await page.until(`!!${q('incident-row')}`);
    state.incidents = [inc(9), ...state.incidents];
    await page.until(`!!${q('new-bar')}`, 3500);
    state.fail = true;
    await page.until("!document.querySelector('.problem').hidden", 3500);
    state.fail = false;
    check(`${name}: bar and message fit in their place`, await page.run("document.querySelectorAll('.slot > :not([hidden])').length === 2 && [...document.querySelectorAll('.slot > *')].every((e) => { const r = e.getBoundingClientRect(), s = e.parentNode.getBoundingClientRect(); return r.top >= s.top && r.bottom <= s.bottom && r.right <= innerWidth; })"));
    check(`${name}: nothing wider than the page`, await page.run(`document.documentElement.scrollWidth <= ${width}`));
    if (mobile) {
      writeFileSync(`${out}test-${name}.png`, Buffer.from((await page.send('Page.captureScreenshot')).data, 'base64'));
      reset();
      state.incidents = [9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => inc(n));
      await page.open(url);
      await page.until(`!!${q('incident-row')}`);
      await page.run('scrollTo(0, 400); 0');
      state.incidents = [inc(10), ...state.incidents];
      check('phone: the bar is in view on a scrolled list', await page.until(`${q('new-bar')}?.getBoundingClientRect().top >= 0`, 3500));
      await page.click(...(await page.run(`(() => { const b = ${q('new-bar')}.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`)));
      await sleep(300);
      check('phone: a click on the bar shows the new incident, not only adds it', await page.run(`(() => { const r = document.querySelector('[data-id=INC-10]').getBoundingClientRect(), s = document.querySelector('.slot').getBoundingClientRect(); return r.top >= s.bottom && r.bottom <= innerHeight; })()`));
      continue;
    }
    writeFileSync(`${out}test-${name}.png`, Buffer.from((await page.send('Page.captureScreenshot')).data, 'base64'));
  }
} catch (error) {
  check('test run', false, error.message);
} finally {
  await page.close();
  server.close();
  server.closeAllConnections();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
