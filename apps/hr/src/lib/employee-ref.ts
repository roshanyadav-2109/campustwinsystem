import "server-only";
import type { Ctx } from "@/lib/context";

// A print link names a person by employee code (E010) or, from older links, by the internal number.
// The code is looked up inside the signed-in organisation only; row security still decides who may see the row,
// and the database function behind the page checks the permission again.
export async function resolveEmployee(ctx: Ctx, ref: string): Promise<number | null> {
  const key = decodeURIComponent(ref).trim();
  if (!key || key.length > 40) return null;
  const { data } = await ctx.db.from("employee").select("id").eq("org_id", ctx.org.id).ilike("code", key.replace(/[\%_]/g, "\$&")).limit(1).maybeSingle();
  if (data?.id) return Number(data.id);
  return /^\d{1,12}$/.test(key) ? Number(key) : null;
}
