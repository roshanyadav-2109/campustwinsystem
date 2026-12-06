import "server-only";
import { BEAT_FRESH_MS, lineOf, trusted, type Beat } from "@/lib/data/marks-file-logic";

// Marks files (migrations 0836-0838; written by eternity-jobs, apps/jobs/src/files.ts): each student's published marks, as the
// Progress page shows them to the student or a parent, kept in R2 (bucket eternity-results, binding RESULTS) so a result day
// is answered by file reads, not by the database (the same rows cost about 400 ms of database time per student, 1 ms to build).
// Students whose ids share id / 16 are one object, marks/v2/<block>.txt, one line per student: "<id><tab><JSON>".
// A file is used only when it can be trusted: the beat (marks/v2/_beat.json) is under 3 minutes old, and the block was built
// after the oldest change of the student's school not yet in a file. Anything else (no binding, no beat, no block, a block
// built before a pending change, a student or school that does not match) returns null, and the caller reads the database.
// How old a shown mark can be: a change reaches the files in about 5-10 s while the relay runs (this reader keeps the beat
// 15 s), so about 20 s; if the relay stops, at most 3 minutes, then the database is read. One log line per read says which.
// Callers pass only a student the signed-in person owns (their own record, or a parent's child from the database).
type Obj = { text(): Promise<string>; customMetadata?: Record<string, string> };
type Bucket = { get(key: string): Promise<Obj | null> };

const BLOCK = 16;
const BEAT_CACHE_MS = 15_000;
let beatCache: { read: number; beat: Beat | null } | null = null;

async function bucket(): Promise<Bucket | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as { RESULTS?: Bucket }).RESULTS ?? null;
  } catch {
    return null; // local dev, or no Cloudflare context
  }
}

function miss(why: string): null {
  console.log(`marks-file: miss (${why})`);
  return null;
}

export async function marksFromFile<T>(studentId: number, schoolId: number): Promise<T[] | null> {
  const b = await bucket();
  if (!b || !Number.isSafeInteger(studentId) || studentId < 0) return null;
  try {
    const now = Date.now();
    if (!beatCache || now - beatCache.read > BEAT_CACHE_MS) {
      const o = await b.get("marks/v2/_beat.json");
      beatCache = { read: now, beat: o ? (JSON.parse(await o.text()) as Beat) : null };
    }
    // no block read at all while the beat is missing or stale
    if (!beatCache.beat || !(now - Date.parse(beatCache.beat.at) < BEAT_FRESH_MS)) return miss("beat stale or missing");
    const o = await b.get(`marks/v2/${Math.floor(studentId / BLOCK)}.txt`);
    if (!o) return miss("no block");
    if (!trusted(beatCache.beat, o.customMetadata?.built, schoolId, now)) return miss("school has a pending change");
    const line = lineOf(await o.text(), studentId);
    if (line === null) return miss("student not in block");
    const f = JSON.parse(line) as { v?: number; student_id?: number; school_id?: number; trend?: T[] };
    if (f.v !== 1 || f.student_id !== studentId || f.school_id !== schoolId || !Array.isArray(f.trend)) return miss("student or school differs");
    console.log("marks-file: hit");
    return f.trend;
  } catch (e) {
    return miss(`error ${(e as Error)?.message ?? e}`.slice(0, 120));
  }
}
