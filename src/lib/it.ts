import "server-only";
import { cache } from "react";
import { getSession, type Session } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// The IT area (0970-0972): Issues, the "why can't they see it" checker, tickets to Eternity.
// Who: the IT coordinator, the head and the main admin. The database decides (core.it_access); this only reads it.
export type ItContext = { session: Session; org: string; it: boolean; mainAdmin: boolean };

export const getItContext = cache(async (): Promise<ItContext | null> => {
  const session = await getSession();
  if (!session || session.role !== "staff") return null;
  const { data: sc } = await createAdminClient().from("school").select("org_id").eq("id", session.schoolId).maybeSingle();
  const org = (sc as { org_id: string | null } | null)?.org_id;
  if (!org) return null;
  const { data } = await (await createClient()).rpc("it_my_context" as never, { p_org: org } as never);
  const c = (data ?? {}) as { it?: boolean; desk?: boolean; main_admin?: boolean };
  if (!c.desk) return null;
  return { session, org, it: !!c.it, mainAdmin: !!c.main_admin };
});

export { productUrl, fixHref, ISSUE_FIX, PRODUCT_LABEL, STATUS_LABEL } from "@/lib/it-shared";
