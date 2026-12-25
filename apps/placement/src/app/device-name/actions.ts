"use server";
import { createClient } from "@/lib/supabase";
import { coreService } from "@/lib/auth/service";
import { safeNext } from "@/lib/auth/gate";
import { devicesOf, markDeviceOk, thisDeviceHash } from "@/lib/device-server";
import type { ActionResult } from "@/components/action-form";

// New computer: name it. The name goes on the audit trail and on the person's own list of computers (for example
// "Placement office PC", "Placement office PC").
export async function nameThisDevice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const name = String(f.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 60) return { error: "Give this computer a name of 2 to 60 letters, for example Placement office PC." };
  const { data } = await (await createClient()).auth.getClaims();
  const userId = typeof data?.claims?.sub === "string" ? data.claims.sub : "";
  const sessionId = typeof data?.claims?.session_id === "string" ? data.claims.session_id : "";
  const hash = await thisDeviceHash();
  if (!userId || !sessionId || !hash) return { error: "Please sign in again." };
  const dev = (await devicesOf(userId, hash)).find((d) => d.this);
  // No record for this computer: the login itself is gone (removed by an admin) or the session is stale. Sign out and start
  // again rather than show a dead end (25 Dec 2026).
  if (!dev) {
    await (await createClient()).auth.signOut().catch(() => undefined);
    return { go: "/login" };
  }
  const { data: ok } = await coreService().rpc("device_rename", { p_user: userId, p_device: dev.id, p_name: name });
  if (ok !== true) return { error: "The name could not be saved. Please try again." };
  await markDeviceOk(sessionId, hash);
  return { go: safeNext(String(f.get("next") ?? "")) };
}
