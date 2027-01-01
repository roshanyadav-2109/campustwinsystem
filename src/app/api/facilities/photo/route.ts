import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { opsKey, opsStorageReady, putOpsObject, deleteOpsObject } from "@/lib/ops-files";

// The photo on a problem someone just reported (Facilities, 0320). Sent through CampusTwin's server into Eternity
// Operations' private bucket under ops/<campus>/facilities/<zone>/, then recorded with maintenance_set_photo, which
// checks the person raised the request and the key sits under its zone. The facilities team sees it in Operations.
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX = 4 * 1024 * 1024;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request: NextRequest) {
  // a form post from this website only
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) return fail("Not allowed.", 403);
  const session = await getSession();
  if (!session) return fail("You've been signed out. Please sign in again.", 401);
  if (!(await opsStorageReady())) return fail("Photo storage is not set up yet; the problem is reported without it.", 503);
  const form = await request.formData().catch(() => null);
  const id = Number(form?.get("request"));
  const file = form?.get("photo");
  if (!Number.isInteger(id) || id <= 0 || !(file instanceof File)) return fail("Choose a photo.");
  if (!TYPES.includes(file.type)) return fail("Use a JPEG, PNG or WebP picture.");
  if (file.size <= 0 || file.size > MAX) return fail("The picture can be up to 4 MB.");
  const supabase = await createClient();
  // row rules: the person who raised it (or the zone's staff) can read it
  const { data: req } = await supabase.schema("ops").from("maintenance_request" as never).select("id, unit_id, school_id, raised_by").eq("id" as never, id as never).maybeSingle();
  const r = req as { id: number; unit_id: number | null; school_id: number; raised_by: string | null } | null;
  if (!r || r.raised_by !== session.userId) return fail("Report not found.", 404);
  const key = opsKey(r.school_id, "facilities", r.unit_id, file.type);
  if (!(await putOpsObject(key, await file.arrayBuffer(), file.type))) return fail("The photo could not be stored. Please try again.", 502);
  const { data: old, error } = await supabase.rpc("maintenance_set_photo" as never, { p_request: id, p_key: key } as never);
  if (error) {
    await deleteOpsObject(key);
    return fail(error.code === "P0001" ? error.message : "The photo could not be added.");
  }
  if (typeof old === "string" && old && old !== key) await deleteOpsObject(old);
  return NextResponse.json({ ok: true });
}
