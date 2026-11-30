import "server-only";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

type Db = Ctx["db"];
export type Opt = { id: number; code: string; name: string };

// The pending convention of fin.approval_request (0324): a function that needs a second person answers "pending:<id>".
export const isPending = (r: unknown): r is string => typeof r === "string" && r.startsWith("pending:");

// Cost centres and funds an organisation has set up (both lists empty until it uses them).
export async function dimensions(db: Db, org: string): Promise<{ costCentres: Opt[]; funds: Opt[] }> {
  const l = loose(db);
  const [cc, fd] = await Promise.all([
    l.from("cost_centre").select("id, code, name").eq("org_id", org).eq("active", true).order("code").limit(500),
    l.from("fund").select("id, code, name").eq("org_id", org).eq("active", true).order("code").limit(200),
  ]);
  return { costCentres: (cc.data ?? []) as Opt[], funds: (fd.data ?? []) as Opt[] };
}

export const isDay = (s: string | undefined | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
export const intOrNull = (s: string | undefined | null) => (s && /^\d+$/.test(s) ? Number(s) : null);
