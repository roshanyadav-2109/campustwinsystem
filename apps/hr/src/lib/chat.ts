import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { loose } from "@/lib/loose";
import { getCtx, ORG_COOKIE } from "@/lib/context";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A light lookup for the chat's frequent calls: the signed-in client and the chosen organisation from its cookie.
// Nothing here is trusted: every database function checks the person belongs to that organisation.
export async function chatDb() {
  const store = await cookies();
  const c = store.get(ORG_COOKIE)?.value ?? "";
  if (UUID.test(c)) return { ldb: loose(await createClient()), org: c };
  const ctx = await getCtx();
  return { ldb: loose(ctx.db), org: ctx.org.id };
}
