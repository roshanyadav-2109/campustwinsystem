import "server-only";
import { redirect } from "next/navigation";
import { getOpsCtx, unitsOf, type OpsCtx, type OpsUnit } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";
import { seesDesk, seesGate } from "@/lib/frontdesk/scope";

// The gate / desk a page works on (?u=), defaulting to the first one the person works in. The database (0319) checks the
// unit on every row; these values only shape the screens.
export type GateScope = { ctx: OpsCtx; ldb: Loose; units: OpsUnit[]; unit: OpsUnit | null; canAct: boolean; qs: string };

export async function gateScope(sp: { u?: string }, area: "desk" | "gate"): Promise<GateScope> {
  const ctx = await getOpsCtx();
  if (!(area === "desk" ? seesDesk(ctx) : seesGate(ctx))) redirect("/home");
  const units = unitsOf(ctx, "gate");
  const unit = units.find((u) => String(u.id) === sp.u) ?? units[0] ?? null;
  return { ctx, ldb: loose(ctx.db), units, unit, canAct: !!unit && !ctx.readOnly && unit.myRole !== "viewer", qs: unit ? `?u=${unit.id}` : "" };
}

export const DESK_TABS = (higherEd: boolean) => [
  { href: "/front-desk", label: "Visitors" },
  ...(higherEd ? [] : [{ href: "/front-desk/passes", label: "Early pick-up passes" }]),
  { href: "/front-desk/log", label: "Calls, couriers, keys" },
  { href: "/front-desk/day", label: "Day report" },
];
export const GATE_TABS = [{ href: "/gate", label: "Scan" }, { href: "/gate/log", label: "Gate log" }];

export const LOG_KIND: Record<string, string> = { enquiry: "Enquiry", call: "Phone call", courier_in: "Courier received", courier_out: "Courier sent", key: "Key handed out" };
export const PASS_STATUS: Record<string, string> = { requested: "Waiting", approved: "Approved", rejected: "Not approved", left: "Left", cancelled: "Cancelled" };
export const startOfTodayIso = () => {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return `${d}T00:00:00+05:30`;
};
export const daysAgoIso = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
