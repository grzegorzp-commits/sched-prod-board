// Records the board in use, in the installed Chrome: node tools/record.mjs <board url> <out.mp4>
// The clock and the red pointer are drawn by this script, not by the board.
// Story: rest the pointer on a row's Ack and click just after a new incident arrives; the list must hold still
// and the row aimed at gets the ack. Then let more come in and click the "N new" bar.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { openChrome, sleep } from './chrome.mjs';

const [url, target] = [process.argv[2], resolve(process.argv[3])];
const frames = mkdtempSync(join(tmpdir(), 'rec-'));
mkdirSync(dirname(target), { recursive: true });
const page = await openChrome({ lang: 'pl-PL', timezone: 'Europe/Warsaw' });
const shots = [];
page.on((m) => {
  if (m.method !== 'Page.screencastFrame') return;
  const file = join(frames, `${String(shots.length).padStart(5, '0')}.jpg`);
  writeFileSync(file, Buffer.from(m.params.data, 'base64'));
  shots.push({ file, at: m.params.metadata.timestamp });
  page.send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
});
const clock = () => { const s = Date.now() / 1000 - shots[0].at; return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
const log = [];
const note = (what, extra = {}) => { const e = { at: clock(), what, ...extra }; log.push(e); console.log(JSON.stringify(e)); };
const ids = () => page.run("[...document.querySelectorAll('[data-testid=incident-row]')].map((r) => r.dataset.id)");
const spot = (id) => page.run(`(() => { const b = document.querySelector('[data-id="${id}"] [data-testid=ack]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
const receipts = () => page.run("import('./api.js').then((m) => m.acks)");
let at = [700, 600];
async function glide(x, y, ms = 900) {
  const [x0, y0] = at;
  for (let i = 1; i <= 30; i++) { const k = i / 30, e = k * k * (3 - 2 * k); await page.mouse('mouseMoved', x0 + (x - x0) * e, y0 + (y - y0) * e); await sleep(ms / 30); }
  at = [x, y];
}
const press = async () => { await page.mouse('mousePressed', ...at); await page.mouse('mouseReleased', ...at); };
async function arrival(before) { for (;;) { const now = await ids(); const fresh = now.filter((i) => !before.includes(i)); if (fresh.length) return fresh; await sleep(20); } }

await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => {
  const t0 = ${Date.now()}; const box = document.createElement('div');
  box.style.cssText = 'position:fixed;right:12px;top:12px;font:600 20px ui-monospace,monospace;background:#111;color:#fff;padding:4px 10px;border-radius:6px;z-index:9;pointer-events:none';
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;left:700px;top:600px;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:3px solid #dc2626;z-index:9;pointer-events:none;box-sizing:border-box';
  document.documentElement.append(box, dot);
  addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => { dot.style.background = '#dc2626'; setTimeout(() => (dot.style.background = ''), 500); }, true);
  window.__start = (s) => setInterval(() => { const t = Date.now() / 1000 - s; box.textContent = String(Math.floor(t / 60)).padStart(2, '0') + ':' + (t % 60).toFixed(1).padStart(4, '0'); }, 50);
})` });
await page.send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 });
await page.open(url);
while (!shots.length) await sleep(10);
await page.until("typeof window.__start === 'function'");
await page.run(`window.__start(${shots[0].at}); 0`);
await page.until("!!document.querySelector('[data-testid=incident-row]')", 15000);
const build = await page.run("document.querySelector('[data-testid=build-sha]').textContent");
note('list is on screen', { build, rows: await ids() });

const bar = () => page.run("document.querySelector('[data-testid=new-bar]')?.textContent ?? ''");
const barShows = async (text) => { while ((await bar()) !== text) await sleep(20); };
const before = await ids();
const aim = before[0];
await sleep(1200);
await glide(...(await spot(aim)));
note('pointer rests on Ack', { aimedAt: aim });
await barShows('1 new');
await sleep(250);
const pressed = clock();
await press();
await page.until("!!document.querySelector('[data-testid=acked]')");
note('ack just after an arrival', { clickAt: pressed, aimedAt: aim, acked: (await receipts()).map((a) => a.id), bar: await bar(), listUnchanged: String(await ids()) === String(before) });
await sleep(1500);
await glide(640, 560);
await barShows('2 new');
note('the bar counts up, the list still holds', { listUnchanged: String(await ids()) === String(before) });
await sleep(1200);
await glide(...(await page.run("(() => { const b = document.querySelector('[data-testid=new-bar]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()")));
note('click on the bar', { bar: await bar() });
await press();
await sleep(300);
note('new incidents are at the top', { rows: await ids(), bar: await bar(), ackedMarkKept: await page.run(`!!document.querySelector('[data-id="${aim}"] [data-testid=acked]')`) });
await sleep(3000);
const all = await receipts();
await page.send('Page.stopScreencast');
const end = Date.now() / 1000;
if (page.errors.length) console.log('script errors', page.errors);
await page.close();

const listing = shots.map((s, i) => `file '${s.file.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, (shots[i + 1]?.at ?? end) - s.at).toFixed(4)}`).join('\n') + `\nfile '${shots.at(-1).file.replace(/\\/g, '/')}'\n`;
writeFileSync(join(frames, 'list.txt'), listing);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'), '-vf', 'fps=25,pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', target]);
rmSync(frames, { recursive: true, force: true });
writeFileSync(target.replace(/\.mp4$/, '.json'), JSON.stringify({ url, build, log, receipts: all }, null, 1));
console.log('saved', target);
