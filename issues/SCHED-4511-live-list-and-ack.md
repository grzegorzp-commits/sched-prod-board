---
id: SCHED-4511
title: Live list with Ack per row
status: ready
plan: R1, R2
---

On-call needs to see new incidents the moment they come in and take one with a click.

- ~~New incidents appear at the top of the list as they arrive, newest first (R1).~~ Changed by product on
  2026-12-28: they wait behind a "N new" bar (`data-testid="new-bar"`) and come in at the top on click. See R1 in `plan.md`.
- Each row gets an **Ack** button (`data-testid="ack"`). Clicking it calls `api.ack(id)` and marks the row
  acked (`data-testid="acked"`) (R2).

Acceptance: a new incident shows in the bar without a reload and at the top after a click on the bar; no row moves
before that click; Ack on a row acks that incident.
