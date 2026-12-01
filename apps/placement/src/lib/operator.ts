import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";

// Eternity's own team (the console). Works without any placement institution of their own; the database decides
// (plc.is_platform_owner) and every console function checks again.
export async function operatorDb() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  if (!data?.claims?.sub || (await isPending(data.claims as never))) return null;
  const { data: ok } = await loose(db).rpc("is_platform_owner");
  return ok === true ? db : null;
}

export async function requireOperator() {
  const db = await operatorDb();
  if (!db) redirect("/home");
  return { db };
}
