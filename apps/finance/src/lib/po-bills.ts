import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getCtx, type Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { FeeCaps } from "@/lib/fees";

// Vendor bills against purchase orders (migration 0850). The orders are made in Eternity Operations; here Finance records the vendor's
// bill and whether it is paid. With the books set up (booksOn) the bill is Finance's own purchase bill, made in Bills and linked to
// the order; without books (Finance Basic) the bill number, date and amount are typed and paid is marked with a payment reference.
// Nothing here uses requireBooks(): a Finance Basic organisation opens these screens too. The database decides who may do what.
export type PoBillCtx = Ctx & { caps: FeeCaps; booksOn: boolean };
const base = cache(async (): Promise<PoBillCtx> => {
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const [{ data: caps }, { data: books }] = await Promise.all([l.rpc("fee_caps", { p_org: ctx.org.id }), l.rpc("po_books_on", { p_org: ctx.org.id })]);
  return { ...ctx, caps: (caps ?? {}) as FeeCaps, booksOn: books === true };
});
export async function poBillCtx(): Promise<PoBillCtx> {
  const c = await base();
  if (!c.caps.all) redirect("/home");
  return c;
}

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);
export type PoRow = { poId: number; poNo: string; poDate: string; vendorId: number; vendor: string; gstin: string | null; partyId: number | null; status: string; total: number; received: number; bills: number; billed: number; paid: number };
export type BillRow = { id: number; poId: number; poNo: string; vendorId: number; vendor: string; billNo: string; billDate: string; amount: number; voucherId: number | null; voucherNumber: string | null; paid: boolean; paidOn: string | null; payRef: string | null; note: string | null };
export type VendorRow = { vendorId: number; name: string; gstin: string | null; partyId: number | null; partyName: string | null; orders: number };

export async function loadPoBills(ctx: PoBillCtx) {
  const l = loose(ctx.db);
  const [po, bl, vn] = await Promise.all([l.rpc("po_list", { p_org: ctx.org.id }), l.rpc("po_bill_list", { p_org: ctx.org.id }), l.rpc("po_vendors", { p_org: ctx.org.id })]);
  const orders = ((po.data ?? []) as Row[]).map((r): PoRow => ({ poId: n(r.po_id), poNo: String(r.po_no), poDate: String(r.po_date), vendorId: n(r.vendor_id), vendor: String(r.vendor), gstin: (r.gstin as string) ?? null, partyId: r.party_id == null ? null : n(r.party_id), status: String(r.status), total: n(r.total), received: n(r.received), bills: n(r.bills), billed: n(r.billed), paid: n(r.paid) }));
  const bills = ((bl.data ?? []) as Row[]).map((r): BillRow => ({ id: n(r.id), poId: n(r.po_id), poNo: String(r.po_no), vendorId: n(r.vendor_id), vendor: String(r.vendor), billNo: String(r.bill_no), billDate: String(r.bill_date), amount: n(r.amount), voucherId: r.voucher_id == null ? null : n(r.voucher_id), voucherNumber: (r.voucher_number as string) ?? null, paid: r.paid === true, paidOn: (r.paid_on as string) ?? null, payRef: (r.pay_ref as string) ?? null, note: (r.note as string) ?? null }));
  const vendors = ((vn.data ?? []) as Row[]).map((r): VendorRow => ({ vendorId: n(r.vendor_id), name: String(r.name), gstin: (r.gstin as string) ?? null, partyId: r.party_id == null ? null : n(r.party_id), partyName: (r.party_name as string) ?? null, orders: n(r.orders) }));
  return { orders, bills, vendors };
}
