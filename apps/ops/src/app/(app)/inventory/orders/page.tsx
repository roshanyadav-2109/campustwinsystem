/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { purCtx, PUR_TABS, PO_STATUS, PO_TONE, num } from "@/lib/purchase/data";
import { SectionTabs, money } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, Status } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Purchase orders" };

export default async function Orders({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const sp = await searchParams;
  const { ldb, access } = await purCtx();
  if (!access.reader) return (<><PageHeader title="Purchase orders" /><Section><Empty>Purchase orders are for the store desk, the principal, finance and Management.</Empty></Section></>);
  const open = sp.v !== "all";
  let q = ldb.schema("ops").from("pur_po").select("id, po_no, request_id, vendor_id, po_date, delivery_date, status, total, closed_short").order("created_at", { ascending: false }).limit(300);
  if (open) q = q.in("status", ["draft", "issued", "partly_received"]);
  const { data } = await q;
  const rows = (data ?? []) as any[];
  const [vn, bills] = await Promise.all([
    rows.length ? ldb.schema("ops").from("pur_vendor").select("id, name").in("id", [...new Set(rows.map((r) => num(r.vendor_id)))]) : Promise.resolve({ data: [] as any[] }),
    rows.length ? ldb.rpc("pur_bill_status", { p_po_ids: rows.map((r) => num(r.id)) }) : Promise.resolve({ data: [] as any[] }),
  ]);
  const vm = new Map(((vn.data ?? []) as any[]).map((v) => [num(v.id), v.name]));
  const bm = new Map(((bills.data ?? []) as any[]).map((b) => [num(b.po_id), b]));
  const tab = (key: string, label: string, on: boolean) => (
    <Link key={key} href={`/inventory/orders?v=${key}`} className={`rounded-md border px-2.5 py-1 text-[13px] ${on ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>{label}</Link>
  );
  return (
    <>
      <PageHeader title="Purchase orders" sub="Orders are made from an approved request and its chosen quotation. Bills and payment are in Eternity Finance." />
      <SectionTabs items={PUR_TABS} at="/inventory/orders" qs="" />
      <div className="mb-3 flex gap-1.5">{tab("open", "Open", open)}{tab("all", "All", !open)}</div>
      <Section flush>
        {!rows.length ? <Empty>No purchase orders here.</Empty> : (
          <Table head={[{ label: "Order" }, { label: "Vendor" }, { label: "Date" }, { label: "Total", right: true }, { label: "Status" }, { label: "Bill in Finance" }]}>
            {rows.map((r) => {
              const b = bm.get(num(r.id));
              return (
                <tr key={r.id}>
                  <td className={td}><Link href={`/inventory/orders/${r.id}`} className="font-medium text-cx-link hover:underline">{r.po_no}</Link></td>
                  <td className={td}>{vm.get(num(r.vendor_id)) ?? ""}</td>
                  <td className={td}>{fmtDate(r.po_date)}{r.delivery_date ? <span className="block text-[12px] text-cx-muted">Due {fmtDate(r.delivery_date)}</span> : null}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.total)}</td>
                  <td className={td}><Status tone={PO_TONE[r.status] ?? "off"}>{PO_STATUS[r.status] ?? r.status}</Status>{r.closed_short ? <span className="block text-[12px] text-cx-muted">Closed short</span> : null}</td>
                  <td className={td}>{b ? `${money(b.billed)} billed, ${money(b.paid)} paid` : <span className="text-cx-muted">Not billed</span>}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>
    </>
  );
}
