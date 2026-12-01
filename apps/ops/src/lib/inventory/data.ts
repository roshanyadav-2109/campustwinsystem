import "server-only";
import { requireArea, headsArea, unitsOf, type OpsCtx, type OpsUnit } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";

// Stores pages (package D). The store comes from ?u=; 0319's row security and functions check the store on every row.
export type StoreScope = { ctx: OpsCtx; ldb: Loose; stores: OpsUnit[]; store: OpsUnit | null; canAct: boolean; isStoreHead: boolean; isHead: boolean; qs: string };

export async function storeScope(sp: { u?: string }): Promise<StoreScope> {
  const ctx = await requireArea("inventory");
  const stores = unitsOf(ctx, "store");
  const store = stores.find((s) => String(s.id) === sp.u) ?? stores[0] ?? null;
  return {
    ctx, ldb: loose(ctx.db), stores, store,
    canAct: !!store && !ctx.readOnly && store.myRole !== "viewer",
    isStoreHead: !!store && !ctx.readOnly && store.myRole === "head",
    isHead: headsArea(ctx, "inventory") && !ctx.readOnly,
    qs: store ? `?u=${store.id}` : "",
  };
}

export const INV_TABS = [
  { href: "/inventory", label: "Overview" }, { href: "/inventory/items", label: "Items" }, { href: "/inventory/moves", label: "Stock in and out" },
  { href: "/inventory/requests", label: "Purchase requests" }, { href: "/inventory/count", label: "Stock check" },
  { href: "/inventory/consumption", label: "Consumption" },
];
export const MOVE_KIND: Record<string, string> = { received: "Received", issued: "Issued", returned: "Returned", adjusted: "Adjusted" };
export const PR_STATUS: Record<string, string> = { requested: "Waiting", approved: "Approved", rejected: "Not approved", ordered: "Ordered", received: "Received", cancelled: "Cancelled" };
export type Item = { id: number; name: string; category: string | null; unit: string; min_stock: number; reorder_qty: number; stock: number; code: string | null; active: boolean };
export const ITEM_COLS = "id, name, category, unit, min_stock, reorder_qty, stock, code, active";
