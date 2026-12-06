// Marks files (migrations 0836-0838): each student's published marks, kept in R2 (bucket eternity-results) and read by the
// Progress page instead of the database. Students whose ids share id / 16 are one object, marks/v2/<block>.txt, one line per
// student: "<student id><tab><file JSON>" (R2 took about 25-30 writes a second for this bucket however many wrote at once:
// 16 to an object makes a result day of 1 lakh students about 4 minutes).
// The database decides who is due (result_files_claim marks them taken), builds each block's text (result_blocks_build: only
// when it changed since the last write; '' when no student is left in it) and clears what was written (result_blocks_done:
// only due rows with no newer change). The beat (marks/v2/_beat.json: the time and, per school, the oldest change not yet in
// a file) tells the page whether to trust a block: older than 3 minutes, or a block built before its school's oldest pending
// change, and the page reads the database instead.
export const FILES_PREFIX = "marks/v2/";
export const OLD_PREFIX = "marks/v1/";   // 0836's one-file-per-student objects: removed by the relay
export const BEAT_KEY = `${FILES_PREFIX}_beat.json`;
export const BLOCK = 16;
export const blockOf = (student: number) => Math.floor(student / BLOCK);
export const blockKey = (block: number) => `${FILES_PREFIX}${block}.txt`;

// What result_files_claim hands out: a student and the time of the change being filed.
export type Claimed = { s: number; since: string };
export function parseClaimed(v: unknown): Claimed[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is Claimed => !!x && typeof x === "object" && Number.isSafeInteger((x as Claimed).s) && (x as Claimed).s >= 0
    && typeof (x as Claimed).since === "string").map((x) => ({ s: x.s, since: x.since }));
}

// The claimed students grouped into blocks, perMessage blocks to a queue message.
export type BlockJob = { b: number; d: Claimed[] };
export function blockMessages(claimed: Claimed[], perMessage = 20): BlockJob[][] {
  const by = new Map<number, Claimed[]>();
  for (const c of claimed) {
    const b = blockOf(c.s);
    const l = by.get(b);
    if (l) l.push(c); else by.set(b, [c]);
  }
  const jobs = [...by.entries()].sort((x, y) => x[0] - y[0]).map(([b, d]) => ({ b, d }));
  const out: BlockJob[][] = [];
  for (let i = 0; i < jobs.length; i += perMessage) out.push(jobs.slice(i, i + perMessage));
  return out;
}
export function parseJobs(v: unknown): BlockJob[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is BlockJob => !!x && typeof x === "object" && Number.isSafeInteger((x as BlockJob).b) && (x as BlockJob).b >= 0)
    .map((x) => ({ b: x.b, d: parseClaimed(x.d).filter((c) => blockOf(c.s) === x.b) }));
}

// What result_blocks_build returns: text null = unchanged since the last write; '' = no student left (delete the object).
export type BlockItem = { b: number; sum: string; built: string; text: string | null };
export function parseBlocks(v: unknown): BlockItem[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is BlockItem => !!x && typeof x === "object" && Number.isSafeInteger((x as BlockItem).b)
    && typeof (x as BlockItem).sum === "string" && typeof (x as BlockItem).built === "string"
    && ((x as BlockItem).text === null || typeof (x as BlockItem).text === "string"));
}

export type Bucket = Pick<R2Bucket, "put" | "delete">;
export type BlockDone = { b: number; sum: string; d: Claimed[] };

// Writes (or deletes) the blocks, 6 at a time (a Worker's limit of open requests); returns what to report as done (a failed
// one is left: its students go back after 10 minutes).
export async function writeBlocks(items: BlockItem[], jobs: BlockJob[], bucket: Bucket, width = 6) {
  const due = new Map(jobs.map((j) => [j.b, j.d]));
  const done: BlockDone[] = [];
  let written = 0, deleted = 0, unchanged = 0, failed = 0;
  let lastError: string | null = null;
  for (let i = 0; i < items.length; i += width) {
    await Promise.all(items.slice(i, i + width).map(async (it) => {
      try {
        if (it.text === null) unchanged++;
        else if (it.text === "") { await bucket.delete(blockKey(it.b)); deleted++; }
        else {
          await bucket.put(blockKey(it.b), it.text, { httpMetadata: { contentType: "text/plain; charset=utf-8" }, customMetadata: { built: it.built } });
          written++;
        }
        done.push({ b: it.b, sum: it.sum, d: due.get(it.b) ?? [] });
      } catch (e) {
        failed++;
        lastError = (e as Error)?.message ?? String(e);
      }
    }));
  }
  return { done, written, deleted, unchanged, failed, lastError };
}

export type Pending = Record<string, string>;
export const beatBody = (at: Date, pending: Pending) => JSON.stringify({ at: at.toISOString(), oldest: pending });
