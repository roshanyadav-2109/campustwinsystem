// Clock helpers. They live outside components on purpose: a page reads the clock once per
// request here instead of calling Date.now() / Math.random() directly while rendering.
const IST_MS = 5.5 * 3600_000;

/** Milliseconds since the epoch, now. */
export function nowMs(): number {
  return Date.now();
}

/** The current instant as an ISO string. */
export function nowIso(): string {
  return new Date(Date.now()).toISOString();
}

/** An ISO instant shifted by `deltaMs` from now. */
export function isoFromNow(deltaMs: number): string {
  return new Date(Date.now() + deltaMs).toISOString();
}

/** Today's date (YYYY-MM-DD) in India time (Asia/Kolkata), shifted by whole days if given. */
export function istToday(dayOffset = 0): string {
  return new Date(Date.now() + IST_MS + dayOffset * 86_400_000).toISOString().slice(0, 10);
}

/** A random integer seed below 1e9. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 1e9);
}
