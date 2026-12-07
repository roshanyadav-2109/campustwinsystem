/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { purCtx, PUR_TABS, REQ_STATUS, REQ_TONE, staffNames, num } from "@/lib/purchase/data";
import { SectionTabs, money } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, btnPrimary, Status } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Purchase requests" };

// One list of purchase requests for the whole institution: department requests raised in CampusTwin and store requests raised
// here are the same record. Approvals by amount slab happen on each request's page; "Waiting for me" lists the ones at my step.
export default async function Requests({ searchParams }: { searchParams: Promise<{ v?: string; u?: string }> }) {
  const sp = await searchParams;
  const { ctx, ldb, access, levels, title, canWrite } = await purCtx();
  const view = sp.v === "all" ? "all" : sp.v === "open" ? "open" : "me";
  const [q, rq] = await Promise.all([
    ldb.rpc("pur_my_queue"),
    ldb.schema("ops").from("pur_request").select("id, req_no, dept_name, store_unit_id, purpose, est_total, status, requested_by, created_at, needed_by, reorder").order("created_at", { ascending: false }).limit(300),
  ]);
  const mine = new Set(((q.data ?? []) as unknown[]).map(Number));
  let rows = (rq.data ?? []) as any[];
  if (sp.u && /^\d+$/.test(sp.u)) rows = rows.filter((r) => String(r.store_unit_id) === sp.u);
  const shown = view === "me" ? rows.filter((r) => mine.has(num(r.id))) : view === "open" ? rows.filter((r) => ["draft", "pending", "approved"].includes(r.status)) : rows;
  const pend = shown.filter((r) => r.status === "pending").map((r) => num(r.id));
  const [names, st] = await Promise.all([
    staffNames(ldb, shown.map((r) => r.requested_by)),
    pend.length ? ldb.schema("ops").from("pur_step").select("request_id, seq, level").in("request_id", pend).eq("status", "pending").order("seq") : Promise.resolve({ data: [] as any[] }),
  ]);
  const waiting = new Map<number, string>();
  for (const s of (st.data ?? []) as any[]) if (!waiting.has(num(s.request_id))) waiting.set(num(s.request_id), s.level);
  const storeName = new Map(ctx.units.filter((u) => u.kind === "store").map((u) => [u.id, u.name]));
  const tab = (key: string, label: string, n?: number) => (
    <Link key={key} href={`/inventory/requests?v=${key}`} aria-current={view === key ? "page" : undefined}
      className={`rounded-md border px-2.5 py-1 text-[13px] ${view === key ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>{label}{n ? ` (${n})` : ""}</Link>
  );
  return (
    <>
      <PageHeader title="Purchase requests" sub="Every request of the institution, from departments and from the stores, with approval by amount.">
        {canWrite && access.staff && <Link href="/inventory/requests/new" className={btnPrimary}>New request</Link>}
      </PageHeader>
      <SectionTabs items={PUR_TABS} at="/inventory/requests" qs="" />
      <div className="mb-3 flex gap-1.5">{tab("me", "Waiting for me", mine.size)}{tab("open", "Open")}{tab("all", "All")}</div>
      <Section flush>
        {!shown.length ? <Empty>{view === "me" ? "Nothing is waiting for your decision." : "No requests here."}</Empty> : (
          <Table head={[{ label: "Number" }, { label: "For" }, { label: "Purpose" }, { label: "Estimate", right: true }, { label: "Raised by" }, { label: "Status" }]}>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link href={`/inventory/requests/${r.id}`} className="font-medium text-cx-link hover:underline">{r.req_no ?? "Draft"}</Link>{r.reorder ? <span className="block text-[12px] text-cx-muted">Reorder</span> : null}</td>
                <td className={td}>{r.store_unit_id ? storeName.get(num(r.store_unit_id)) ?? r.dept_name : r.dept_name}{r.needed_by ? <span className="block text-[12px] text-cx-muted">Needed by {fmtDate(r.needed_by)}</span> : null}</td>
                <td className={`${td} max-w-[320px] truncate`}>{r.purpose}</td>
                <td className={`${td} text-right tabular-nums`}>{money(r.est_total)}</td>
                <td className={td}>{names.get(num(r.requested_by)) ?? ""}<span className="block text-[12px] text-cx-muted">{fmtDate(String(r.created_at).slice(0, 10))}</span></td>
                <td className={td}><Status tone={REQ_TONE[r.status] ?? "off"}>{REQ_STATUS[r.status] ?? r.status}</Status>
                  {waiting.has(num(r.id)) ? <span className="block text-[12px] text-cx-muted">at {title(waiting.get(num(r.id))!)}</span> : null}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <p className="mt-3 text-[12.5px] text-cx-muted">{levels.edition === "school" ? "Approval goes to the principal, then Management or the trust for larger amounts." : levels.edition === "college" ? "Approval goes from the head of department to the principal and Management by amount." : "Approval goes from the head of department through the dean, registrar and finance officer to the Vice-Chancellor by amount."} Change the bands under Approval rules.</p>
    </>
  );
}
