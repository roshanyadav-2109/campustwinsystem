// The pure part of the marks-file reader (src/lib/data/marks-file.ts), kept apart so it can be tested outside Next.js
// (scripts/test-marks-file.mjs).
export type Beat = { at: string; oldest: Record<string, string> };
export const BEAT_FRESH_MS = 180_000;

// The line of one student in a block's text, or null.
export function lineOf(text: string, studentId: number): string | null {
  const head = `${studentId}\t`;
  let at = text.startsWith(head) ? 0 : text.indexOf(`\n${head}`);
  if (at < 0) return null;
  if (at > 0) at += 1;
  const end = text.indexOf("\n", at);
  return text.slice(at + head.length, end < 0 ? undefined : end);
}

// Whether a block may be used: a fresh beat, and built after the school's oldest pending change.
export function trusted(beat: Beat | null, built: string | undefined, schoolId: number, now: number): boolean {
  if (!beat || !(now - Date.parse(beat.at) < BEAT_FRESH_MS)) return false;
  const b = Date.parse(built ?? "");
  if (!Number.isFinite(b)) return false;
  const pending = beat.oldest?.[String(schoolId)];
  return !pending || b >= Date.parse(pending);
}
