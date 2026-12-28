import { ack, fetchIncidents } from './api.js';
import { localTime } from './time.js';

const REFRESH_MS = 2000; // R4
const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
const list = $('incident-list');
const loader = $('loader');
const problem = document.querySelector('.problem');

const rows = new Map(); // incident id -> its <li>, kept across refreshes so an acked mark and focus survive

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const empty = el('p', { className: 'note', textContent: 'No incidents tonight.' }); // on the page only while there are none
empty.dataset.testid = 'empty';

function makeRow(i) {
  const time = el('time', { dateTime: i.openedAt, textContent: localTime(i.openedAt) });
  const action = el('span', { className: 'action' });
  const button = el('button', { type: 'button', textContent: 'Ack' });
  button.dataset.testid = 'ack';
  button.setAttribute('aria-label', `Ack ${i.id}`);
  button.addEventListener('click', () => takeIncident(i.id, button, action));
  action.append(button);
  const row = el(
    'li',
    { className: `row ${i.severity}` },
    el('span', { className: 'id', textContent: i.id }),
    el('span', { className: 'sev', textContent: i.severity }),
    el('span', { className: 'what', textContent: `${i.service} · ${i.region} · ${i.summary}` }),
    time,
    action,
  );
  row.dataset.testid = 'incident-row';
  row.dataset.id = i.id;
  return row;
}

// R2: the row is marked acked only after the API has answered.
async function takeIncident(id, button, action) {
  button.disabled = true;
  button.textContent = 'Acking…';
  try {
    await ack(id);
    const mark = el('span', { className: 'acked', textContent: 'Acked' });
    mark.dataset.testid = 'acked';
    action.replaceChildren(mark);
  } catch (error) {
    console.error(error);
    button.disabled = false;
    button.textContent = 'Ack failed, retry';
  }
}

// R1: the API's order is newest first; rows already on screen are moved, not rebuilt.
function render(incidents) {
  const current = new Set(incidents.map((i) => i.id));
  for (const [id, row] of rows) {
    if (!current.has(id)) {
      row.remove();
      rows.delete(id);
    }
  }
  incidents.forEach((i, index) => {
    if (!rows.has(i.id)) rows.set(i.id, makeRow(i));
    const row = rows.get(i.id);
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
  });
  loader.remove(); // R3
  if (incidents.length) empty.remove();
  else list.before(empty);
}

async function refresh() {
  try {
    const { incidents } = await fetchIncidents();
    render(incidents);
    problem.hidden = true;
  } catch (error) {
    console.error(error);
    problem.hidden = false;
  }
}

// The next refresh is counted from the start of the last one, and two never run at once.
let timer = null; // null while a refresh is running
async function watch() {
  clearTimeout(timer);
  timer = null;
  const started = Date.now();
  await refresh();
  timer = setTimeout(watch, Math.max(0, REFRESH_MS - (Date.now() - started)));
}

// Browsers slow the timers of a hidden tab, so catch up as soon as on-call looks at the board again.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && timer !== null) watch();
});

watch();
