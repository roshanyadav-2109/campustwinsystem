import "server-only";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";

// People who keep employee records: HR head and HR executive (the database
// decides, through hr.can_edit_records). Pages only they may open call this.
export async function isEditor(): Promise<boolean> {
  const { db, org } = await getCtx();
  const { data } = await db.rpc("can_edit_records", { p_org: org.id });
  return data === true;
}

export async function requireEditor() {
  const ctx = await getCtx();
  const { data } = await ctx.db.rpc("can_edit_records", { p_org: ctx.org.id });
  if (data !== true) redirect("/home");
  return ctx;
}
