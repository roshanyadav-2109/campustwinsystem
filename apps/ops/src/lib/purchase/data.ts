/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { cache } from "react";
import { requireArea, type OpsCtx } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";

// Store and purchase (migration 0850) in Eternity Operations, Inventory area. One flow for every request: a department
// request raised in CampusTwin and a store request raised here are the same record. The database (0850) decides who may
// do what; these helpers only read. The institution's own titles for the approval levels come from public.pur_levels().
export const REQ_STATUS: Record<string, string> = { draft: "Draft", pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled", ordered: "Ordered" };
export const REQ_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { draft: "off", pending: "warn", approved: "ok", rejected: "bad", cancelled: "off", ordered: "ok" };
export const PO_STATUS: Record<string, string> = { draft: "Draft", issued: "Issued", partly_received: "Partly received", received: "Received", cancelled: "Cancelled" };
export const PO_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { draft: "off", issued: "warn", partly_received: "warn", received: "ok", cancelled: "bad" };
export const STEP_STATUS: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", skipped: "Skipped" };
export const ALL_LEVELS = ["store_head", "dept_head", "dean", "stores_head", "registrar", "finance_head", "head", "management"] as const;

export type Levels = {
  edition: "school" | "college" | "university";
  titles: Record<string, string>;
  ownSlabs: boolean; approvalsOn: boolean;
  slabs: { up_to: number | null; chain: string[] }[];
  rules: { quote_above: number; quote_min: number; overrun_pct: number };
};
export type Access = { staff: boolean; desk: boolean; reader: boolean; manage: boolean; settings: boolean };
export type PurCtx = { ctx: OpsCtx; ldb: Loose; access: Access; levels: Levels; canWrite: boolean; title: (level: string) => string };

export const purCtx = cache(async (): Promise<PurCtx> => {
  const ctx = await requireArea("inventory");
  const ldb = loose(ctx.db);
  const [a, l] = await Promise.all([ldb.rpc("pur_my_access"), ldb.rpc("pur_levels")]);
  const access: Access = { staff: !!a.data?.staff, desk: !!a.data?.desk, reader: !!a.data?.reader, manage: !!a.data?.manage, settings: !!a.data?.settings };
  const levels: Levels = {
    edition: (l.data?.edition ?? "school") as Levels["edition"], titles: l.data?.titles ?? {}, ownSlabs: !!l.data?.own_slabs, approvalsOn: !!l.data?.approvals_on,
    slabs: (l.data?.slabs ?? []).map((s: any) => ({ up_to: s.up_to == null ? null : Number(s.up_to), chain: s.chain ?? [] })),
    rules: { quote_above: Number(l.data?.rules?.quote_above ?? 25000), quote_min: Number(l.data?.rules?.quote_min ?? 3), overrun_pct: Number(l.data?.rules?.overrun_pct ?? 10) },
  };
  return { ctx, ldb, access, levels, canWrite: !ctx.readOnly, title: (lv) => levels.titles[lv] ?? lv };
});

export const num = (v: unknown) => (v == null ? 0 : Number(v));

/** Staff names for a set of ids (one query). */
export async function staffNames(ldb: Loose, ids: unknown[]): Promise<Map<number, string>> {
  const u = [...new Set(ids.filter((x): x is number => typeof x === "number"))];
  const m = new Map<number, string>();
  if (!u.length) return m;
  const { data } = await ldb.from("staff").select("id, full_name").in("id", u);
  for (const s of (data ?? []) as any[]) m.set(Number(s.id), String(s.full_name));
  return m;
}

export const PUR_TABS = [
  { href: "/inventory", label: "Stores" },
  { href: "/inventory/requests", label: "Requests" }, { href: "/inventory/orders", label: "Orders" }, { href: "/inventory/vendors", label: "Vendors" },
  { href: "/inventory/issues", label: "Issue to staff" }, { href: "/inventory/reorder", label: "Reorder" }, { href: "/inventory/reports", label: "Reports" },
  { href: "/inventory/purchase-rules", label: "Approval rules" },
];
