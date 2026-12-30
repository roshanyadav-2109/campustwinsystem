import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx, MODES, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, rs, fmtDate, todayIST } from "@/lib/format";
import { GatewayDetailButton, type GwPayment } from "@/components/gateway-payment";
import { Pic } from "@/components/pic";
import { onPhone } from "@/phone/on-phone";
import { PhoneFeeReceipts } from "@/phone/fee-receipts";
import { MODE_PIC, MODE_SHORT } from "@/lib/mode-pic";
import { PageHeader, Section, Table, Chip, td, tdHide, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Fee receipts" };
const PAGE = 50;

export default async function Receipts({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; mode?: string; page?: string }> }) {
  const { db, org, caps } = await feeCtx("collect");
  const sp = await searchParams;
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const today = todayIST();
  const to = ok(sp.to) ? sp.to! : today;
  const from = ok(sp.from) && sp.from! <= to ? sp.from! : to;
  const mode = MODES.some(([v]) => v === sp.mode) ? sp.mode! : "";
  const page = Math.max(1, Number(sp.page) || 1);
  let q = loose(db).from("fee_receipt").select("id, number, receipt_date, amount, mode, status, reference, payer:payer!fee_receipt_org_id_payer_id_fkey(id, name, admission_no)", { count: "exact" })
    .eq("org_id", org.id).gte("receipt_date", from).lte("receipt_date", to).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (mode) q = q.eq("mode", mode);
  const phone = await onPhone();
  const { data, count } = await q;
  const rows = (data ?? []) as { id: number; number: string; receipt_date: string; amount: number; mode: string; status: string; reference: string | null; payer: { id: number; name: string; admission_no: string } }[];
  // 1073: receipts made by importing past gateway payments keep everything the gateway told (row security: fee staff)
  const { data: gw } = rows.length ? await loose(db).from("gateway_payment")
    .select("receipt_id, payment_id, order_id, amount, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw").eq("org_id", org.id).in("receipt_id", rows.map((r) => r.id)) : { data: [] };
  const paid = new Map(((gw ?? []) as (GwPayment & { receipt_id: number })[]).map((p) => [p.receipt_id, { ...p, currency: "INR" }]));
  const total = rows.filter((r) => r.status === "posted").reduce((s, r) => s + Number(r.amount), 0);
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = (p: number) => `/fees/receipts?${new URLSearchParams({ from, to, ...(mode ? { mode } : {}), page: String(p) })}`;
  return (
    <div>
      <PageHeader title="Fee receipts" sub={caps.all ? undefined : "Yours only"}>
        <form className="flex flex-wrap items-center gap-2">
          <input type="date" name="from" defaultValue={from} aria-label="From" className={`${inputBase} w-auto`} />
          <input type="date" name="to" defaultValue={to} aria-label="To" className={`${inputBase} w-auto`} />
          <select name="mode" defaultValue={mode} aria-label="How paid" className={`${inputBase} w-auto`}><option value="">Any mode</option>{MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      {rows.length && phone ? <PhoneFeeReceipts rows={rows} paid={paid} /> : <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Paid by" }, { label: "Receipt", hide: true }, { label: "Date", hide: true }, { label: "Amount", right: true }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><Who id={r.payer.id} name={r.payer.name} href={`/print/receipt/${r.id}`} /></td><td className={tdHide}>{r.payer.admission_no}</td>
                <td className={td}><span className="flex items-center gap-2.5"><Pic name={MODE_PIC[r.mode] ?? "money"} size={30} /><span className="min-w-0"><span className="block">{MODE_SHORT[r.mode] ?? MODE_LABEL[r.mode]}</span>{r.reference && <span className="block max-w-[200px] truncate text-[12.5px] text-cx-muted">{r.reference}</span>}{paid.has(r.id) && <GatewayDetailButton p={paid.get(r.id)!} />}</span></span></td>
                <td className={tdHide}><Link href={`/print/receipt/${r.id}`} className={linkCls}>{r.number}</Link>{r.status !== "posted" && <span className="ml-2"><Chip tone="bad">{r.status}</Chip></span>}</td>
                <td className={tdHide}>{fmtDate(r.receipt_date)}</td>
                <td className={`${td} text-right text-[14px] font-semibold tabular-nums ${r.status === "posted" ? "text-[#0b8a3e]" : "text-cx-muted line-through"}`}>{rs(r.amount)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty pic="receipt">No receipts on these dates</Empty>}
      </Section>}
      <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
        <span>Page total, cancelled left out: {amt(total)}</span>
        {page > 1 && <Link href={link(page - 1)} className={linkCls}>Previous</Link>}
        {pages > 1 && <span>Page {page} of {pages}</span>}
        {page < pages && <Link href={link(page + 1)} className={linkCls}>Next</Link>}
      </p>
    </div>
  );
}
