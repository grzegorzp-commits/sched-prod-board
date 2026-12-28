// The incident API client. Keep using it: the ack needs the latest cursor, and it keeps it for you.
import { API, SESSION } from './config.js';

// A request with no answer by then is aborted, so one hung request can't stop the board. It has to be aborted,
// not only given up on: the browser makes the next request for the same address wait for it.
const ANSWER_MS = 8000;

let cursor = null;

/** This board's incidents, newest first: { updatedAt, incidents: [{ id, service, region, summary, severity, openedAt }] }. */
export async function fetchIncidents() {
  const url = new URL(`${API}/incidents`);
  url.searchParams.set('t', SESSION);
  if (cursor) url.searchParams.set('since', cursor);
  const res = await fetch(url, { signal: AbortSignal.timeout(ANSWER_MS) });
  if (!res.ok) throw new Error(`incidents: ${res.status} ${await res.text()}`);
  const page = await res.json();
  cursor = page.cursor;
  return page;
}

/** Acks one incident: { id, ackedAt, receipt }. Every receipt is also kept in `acks` and logged. */
export const acks = [];
export async function ack(id) {
  const url = new URL(`${API}/ack`);
  url.searchParams.set('t', SESSION);
  url.searchParams.set('id', id);
  url.searchParams.set('cursor', cursor);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ack: ${res.status} ${await res.text()}`);
  const reply = await res.json();
  acks.push(reply);
  console.info('ack', reply.id, reply.ackedAt, reply.receipt);
  return reply;
}
