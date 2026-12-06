import "server-only";
// Start places of a room exam (migration 0845; apps/jobs/src/exam.ts, ExamGate): before starting an exam whose room is on,
// the website asks eternity-jobs (service binding JOBS) for a place, so a whole hall pressing Start together is let in a few
// at a time instead of all at once; the place is given back right after the start. If the place service cannot be
// reached the start goes ahead as before (never blocked by the room).
type Fetcher = { fetch(input: string, init?: RequestInit): Promise<Response> };

async function jobs(): Promise<Fetcher | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as { JOBS?: Fetcher }).JOBS ?? null;
  } catch {
    return null; // local dev, or no Cloudflare context
  }
}

/** A place (a ticket to give back), "busy" when none came free within the wait, or null (start without one). */
export async function startPlace(): Promise<string | "busy" | null> {
  const j = await jobs();
  if (!j) return null;
  try {
    const r = await j.fetch("https://jobs/exam/gate/acquire?wait=25000", { method: "POST" });
    if (!r.ok) return null;
    const x = (await r.json()) as { ticket?: string; busy?: boolean };
    return typeof x.ticket === "string" ? x.ticket : x.busy ? "busy" : null;
  } catch {
    return null;
  }
}

export async function givePlaceBack(ticket: string): Promise<void> {
  const j = await jobs();
  if (!j) return;
  try {
    await j.fetch("https://jobs/exam/gate/release", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket }) });
  } catch { /* it comes back by itself after 20 s */ }
}
