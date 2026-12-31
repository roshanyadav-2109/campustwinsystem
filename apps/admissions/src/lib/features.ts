import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isClosed } from "@/lib/closed";

// What our company console has switched off for this organisation (1181, core.closed_pages). Remembered for half a minute in this
// Worker copy, so a page costs no extra call. If the answer cannot be had, nothing is closed: a hiccup must never lock an office out.
const PRODUCT = "admissions";
const kept = new Map<string, { at: number; pages: string[] }>();
export async function closedPages(org: string | null | undefined): Promise<string[]> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!org || !key) return [];
  const hit = kept.get(org);
  if (hit && Date.now() - hit.at < 30_000) return hit.pages;
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/closed_pages`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(4000),
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "core" },
      body: JSON.stringify({ p_org: org, p_product: PRODUCT }),
    });
    if (!r.ok) return hit?.pages ?? [];
    const pages = ((await r.json()) ?? []) as string[];
    if (kept.size > 500) kept.clear();
    kept.set(org, { at: Date.now(), pages });
    return pages;
  } catch {
    return hit?.pages ?? [];
  }
}

/** Stops here when the page (or the action sent from it) is switched off. src/proxy.ts writes the address into x-page. */
export async function stopIfClosed(closed: string[]) {
  if (!closed.length) return;
  const path = (await headers()).get("x-page") ?? "";
  if (path && isClosed(closed, path)) redirect(closed[0] === "*" ? "/not-on?all=1" : "/not-on");
}
