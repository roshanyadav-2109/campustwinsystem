import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { opsKey, opsStorageReady, putOpsObject, deleteOpsObject } from "@/lib/ops-files";

// "I want to return this" (1140), with up to 3 pictures. As the photo on a reported problem: through CampusTwin's server
// into Eternity Operations' private bucket, under ops/<campus>/returns/<zone or store>/. The database checks that the person
// holds the thing and that each key sits under its place; Operations opens the pictures through short signed links.
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX = 4 * 1024 * 1024;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) return fail("Not allowed.", 403);
  const session = await getSession();
  if (!session) return fail("You've been signed out. Please sign in again.", 401);
  const form = await request.formData().catch(() => null);
  const asset = Number(form?.get("asset"));
  const note = String(form?.get("note") ?? "").trim().slice(0, 500);
  const files = (form?.getAll("photo") ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!Number.isInteger(asset) || asset <= 0) return fail("Choose what you are returning.");
  if (files.length > 3) return fail("Add at most 3 pictures.");
  if (files.some((f) => !TYPES.includes(f.type))) return fail("Use JPEG, PNG or WebP pictures.");
  if (files.some((f) => f.size > MAX)) return fail("Each picture can be up to 4 MB.");
  const supabase = await createClient();
  // only what this person holds comes back
  const { data } = await supabase.rpc("ops_my_things" as never);
  const thing = ((data ?? []) as unknown as { id: number; unit_id: number; school_id: number }[]).find((t) => t.id === asset);
  if (!thing) return fail("Only the person who holds this can ask to return it.", 403);
  if (files.length && !(await opsStorageReady())) return fail("Picture storage is not set up yet. Send it without pictures.", 503);
  const keys: string[] = [];
  const clear = () => Promise.all(keys.map((k) => deleteOpsObject(k)));
  for (const f of files) {
    const key = opsKey(thing.school_id, "returns", thing.unit_id, f.type);
    if (!(await putOpsObject(key, await f.arrayBuffer(), f.type))) { await clear(); return fail("A picture could not be stored. Please try again.", 502); }
    keys.push(key);
  }
  const { error } = await supabase.rpc("ops_asset_return_ask" as never, { p_asset: asset, p_note: note || null, p_photos: keys } as never);
  if (error) {
    await clear();
    return fail(error.code === "P0001" ? error.message : "The request could not be sent.");
  }
  revalidatePath("/dashboard/my-requests");
  return NextResponse.json({ ok: true });
}
