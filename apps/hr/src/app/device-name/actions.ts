"use server";
import { createClient } from "@/lib/supabase";
import { serviceClient } from "@/lib/service";
import { claimInfo } from "@/lib/second-step";
import { safeNext } from "@/lib/safe-next";
import { devicesOf, markDeviceOk, thisDeviceHash } from "@/lib/device-server";
import type { ActionResult } from "@/components/action-form";

// New computer: name it. Required in HR. The name goes on the access log and on the HR Head's list of this login's computers
// (for example "Accounts office PC", "Reception desk").
export async function nameThisDevice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const name = String(f.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 60) return { error: "Give this computer a name of 2 to 60 letters, for example Accounts office PC." };
  const { data } = await (await createClient()).auth.getClaims();
  const i = claimInfo(data?.claims as Record<string, unknown> | undefined);
  const hash = await thisDeviceHash();
  if (!i.userId || !i.sessionId || !hash) return { error: "Please sign in again." };
  const dev = (await devicesOf(i.userId, hash)).find((d) => d.this);
  // No record for this computer: the login itself is gone (removed by an admin) or the session is stale. Sign out and start
  // again rather than show a dead end (25 Dec 2026).
  if (!dev) {
    await (await createClient()).auth.signOut().catch(() => undefined);
    return { go: "/login" };
  }
  const { data: ok } = await serviceClient("core").rpc("device_rename" as never, { p_user: i.userId, p_device: dev.id, p_name: name } as never);
  if (ok !== true) return { error: "The name could not be saved. Please try again." };
  await serviceClient("hr").rpc("device_new_notice" as never, { p_user: i.userId, p_device: dev.id, p_name: name } as never);
  await markDeviceOk(i.sessionId, hash);
  return { go: safeNext(String(f.get("next") ?? "")) };
}
