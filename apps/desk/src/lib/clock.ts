// Reads the clock outside render, so pages do not call Date.now() themselves.
export function nowMs(): number {
  return Date.now();
}

/** An ISO instant shifted by `deltaMs` from now. */
export function isoFromNow(deltaMs: number): string {
  return new Date(Date.now() + deltaMs).toISOString();
}
