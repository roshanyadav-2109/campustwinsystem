import Link from "next/link";
import { feeCtx, MODES, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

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
  let q = loose(db).from("fee_receipt").select("id, number, receipt_date, amount, mode, status, reference, payer:payer!fee_receipt_org_id_payer_id_fkey(name, admission_no)", { count: "exact" })
    .eq("org_id", org.id).gte("receipt_date", from).lte("receipt_date", to).order("id", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (mode) q = q.eq("mode", mode);
  const { data, count } = await q;
  const rows = (data ?? []) as { id: number; number: string; receipt_date: string; amount: number; mode: string; status: string; reference: string | null; payer: { name: string; admission_no: string } }[];
  const total = rows.filter((r) => r.status === "posted").reduce((s, r) => s + Number(r.amount), 0);
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = (p: number) => `/fees/receipts?${new URLSearchParams({ from, to, ...(mode ? { mode } : {}), page: String(p) })}`;
  return (
    <div>
      <PageHeader title="Fee receipts" sub={caps.all ? "All receipts" : "Receipts you took"}>
        <form className="flex flex-wrap items-center gap-2">
          <input type="date" name="from" defaultValue={from} aria-label="From" className={`${inputBase} w-auto`} />
          <input type="date" name="to" defaultValue={to} aria-label="To" className={`${inputBase} w-auto`} />
          <select name="mode" defaultValue={mode} aria-label="Mode" className={`${inputBase} w-auto`}><option value="">Any mode</option>{MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Receipt" }, { label: "Date" }, { label: "Payer" }, { label: "Mode" }, { label: "Amount", right: true }]}>
            {rows.map((r) => (
              <tr key={r.id}><td className={td}><Link href={`/print/receipt/${r.id}`} className={linkCls}>{r.number}</Link>{r.status !== "posted" ? ` (${r.status})` : ""}</td><td className={td}>{fmtDate(r.receipt_date)}</td>
                <td className={td}>{r.payer.name} <span className="text-cx-faint">{r.payer.admission_no}</span></td><td className={td}>{MODE_LABEL[r.mode]}{r.reference ? `, ${r.reference}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td></tr>
            ))}
          </Table>
        ) : <Empty>No receipts in this range.</Empty>}
      </Section>
      <p className="mt-3 flex items-center gap-3 text-[13px] text-cx-muted">
        <span>Valid receipts on this page: {amt(total)}</span>
        {page > 1 && <Link href={link(page - 1)} className={linkCls}>Previous</Link>}
        {pages > 1 && <span>Page {page} of {pages}</span>}
        {page < pages && <Link href={link(page + 1)} className={linkCls}>Next</Link>}
      </p>
    </div>
  );
}
