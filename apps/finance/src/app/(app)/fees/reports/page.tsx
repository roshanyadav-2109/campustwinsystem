import Link from "next/link";
import { feeCtx, MODE_LABEL } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, fyOf, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Fee reports" };

const TABS = [["collection", "Collection"], ["head", "By fee head"], ["ageing", "Ageing"], ["concessions", "Concessions and waivers"], ["check", "Ledger check"]] as const;
const BY = [["day", "By day"], ["mode", "By mode"], ["head", "By head"], ["class", "By class"], ["cashier", "By cashier"]] as const;
const R = "px-3 py-2.5 text-right tabular-nums";

export default async function FeeReports({ searchParams }: { searchParams: Promise<{ r?: string; by?: string; from?: string; to?: string }> }) {
  const { db, org } = await feeCtx("all");
  const sp = await searchParams;
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const today = todayIST();
  const tab = TABS.find((t) => t[0] === sp.r)?.[0] ?? "collection";
  const by = BY.find((b) => b[0] === sp.by)?.[0] ?? "day";
  const to = ok(sp.to) ? sp.to! : today;
  const from = ok(sp.from) && sp.from! <= to ? sp.from! : fyOf(to).start;
  const l = loose(db);
  const q = (extra: Record<string, string>) => new URLSearchParams({ r: tab, by, from, to, ...extra }).toString();

  let body: React.ReactNode = null;
  if (tab === "collection") {
    const { data } = await l.rpc("fee_collection", { p_org: org.id, p_from: from, p_to: to, p_by: by });
    const rows = (data ?? []) as { bucket: string; receipts: number; amount: number }[];
    const total = rows.reduce((s, r) => s + Number(r.amount), 0);
    body = rows.length ? (
      <Table head={[{ label: BY.find((b) => b[0] === by)![1].replace("By ", "") }, { label: "Receipts", right: true }, { label: "Amount", right: true }]}>
        {rows.map((r) => <tr key={r.bucket}><td className={td}>{by === "mode" ? MODE_LABEL[r.bucket] ?? r.bucket : by === "day" ? fmtDate(r.bucket) : r.bucket}</td><td className={R}>{r.receipts}</td><td className={R}>{amt(r.amount)}</td></tr>)}
        <tr><td className={td}><b>Total</b></td><td className={R} /><td className={R}><b>{amt(total)}</b></td></tr>
      </Table>
    ) : <Empty>No receipts in this range.</Empty>;
  } else if (tab === "head") {
    const { data } = await l.rpc("fee_by_head", { p_org: org.id, p_from: from, p_to: to });
    const rows = (data ?? []) as { head: string; demanded: number; concession: number; waived: number; collected: number; outstanding: number }[];
    body = rows.length ? (
      <Table head={[{ label: "Head" }, { label: "Demanded", right: true }, { label: "Concession", right: true }, { label: "Waived", right: true }, { label: "Collected", right: true }, { label: "Outstanding", right: true }]}>
        {rows.map((r) => <tr key={r.head}><td className={td}>{r.head}</td><td className={R}>{amt(r.demanded)}</td><td className={R}>{amt(r.concession, true)}</td><td className={R}>{amt(r.waived, true)}</td><td className={R}>{amt(r.collected)}</td><td className={R}>{amt(r.outstanding)}</td></tr>)}
      </Table>
    ) : <Empty>No demands fall due in this range.</Empty>;
  } else if (tab === "ageing") {
    const { data } = await l.rpc("fee_ageing", { p_org: org.id, p_as_of: to });
    const rows = (data ?? []) as { class_key: string; payers: number; not_yet_due: number; age_0_30: number; age_31_60: number; age_61_90: number; age_over_90: number; total: number }[];
    body = rows.length ? (
      <Table head={[{ label: "Class" }, { label: "Payers", right: true }, { label: "Not yet due", right: true }, { label: "0-30", right: true }, { label: "31-60", right: true }, { label: "61-90", right: true }, { label: "Over 90", right: true }, { label: "Total", right: true }]}>
        {rows.map((r) => <tr key={r.class_key}><td className={td}>{r.class_key}</td><td className={R}>{r.payers}</td><td className={R}>{amt(r.not_yet_due, true)}</td><td className={R}>{amt(r.age_0_30, true)}</td><td className={R}>{amt(r.age_31_60, true)}</td><td className={R}>{amt(r.age_61_90, true)}</td><td className={R}>{amt(r.age_over_90, true)}</td><td className={R}>{amt(r.total)}</td></tr>)}
      </Table>
    ) : <Empty>Nothing is outstanding.</Empty>;
  } else if (tab === "concessions") {
    const { data } = await l.rpc("fee_concessions", { p_org: org.id, p_from: from, p_to: to });
    const rows = (data ?? []) as { payer_id: number; admission_no: string; name: string; class_key: string | null; category: string | null; gross: number; concession: number; waived: number }[];
    body = rows.length ? (
      <Table head={[{ label: "Payer" }, { label: "Class" }, { label: "Category" }, { label: "Gross", right: true }, { label: "Concession", right: true }, { label: "Waived", right: true }]}>
        {rows.map((r) => <tr key={r.payer_id}><td className={td}><Link href={`/fees/payers/${r.payer_id}`} className={linkCls}>{r.name}</Link> <span className="text-cx-faint">{r.admission_no}</span></td><td className={td}>{r.class_key}</td><td className={td}>{r.category}</td><td className={R}>{amt(r.gross)}</td><td className={R}>{amt(r.concession, true)}</td><td className={R}>{amt(r.waived, true)}</td></tr>)}
      </Table>
    ) : <Empty>No concessions or waivers in this range.</Empty>;
  } else {
    const { data } = await l.rpc("fee_receivable_check", { p_org: org.id });
    const c = (data ?? [])[0] as { demand_balance: number; advance_held: number; fee_position: number; ledger_balance: number; difference: number } | undefined;
    body = c ? (
      <Table head={[{ label: "Measure" }, { label: "Amount", right: true }]}>
        <tr><td className={td}>Still to collect (fee books)</td><td className={R}>{amt(c.demand_balance)}</td></tr>
        <tr><td className={td}>Less advances held</td><td className={R}>{amt(c.advance_held)}</td></tr>
        <tr><td className={td}>Net fee position</td><td className={R}>{amt(c.fee_position)}</td></tr>
        <tr><td className={td}>Receivable account, payers only (ledger)</td><td className={R}>{amt(c.ledger_balance)}</td></tr>
        <tr><td className={td}><b>Difference (must be zero)</b></td><td className={R}><b>{amt(c.difference)}</b></td></tr>
      </Table>
    ) : <Empty>No access.</Empty>;
  }
  return (
    <div>
      <PageHeader title="Fee reports" sub={tab === "ageing" ? `As of ${fmtDate(to)}` : `${fmtDate(from)} to ${fmtDate(to)}`}>
        {tab !== "check" && <Link href={`/fees/reports/csv?${q({})}`} className={btnGhost}>Download CSV</Link>}
      </PageHeader>
      <nav className="mb-3 flex flex-wrap gap-1">
        {TABS.map(([k, t]) => <Link key={k} href={`/fees/reports?${q({ r: k })}`} aria-current={tab === k ? "page" : undefined} className={`rounded-md px-3 py-1.5 text-[13.5px] ${tab === k ? "bg-cx-sel font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-hover"}`}>{t}</Link>)}
      </nav>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="r" value={tab} />
        {tab === "collection" && <select name="by" defaultValue={by} aria-label="Group by" className={`${inputBase} w-auto`}>{BY.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
        {tab !== "ageing" && tab !== "check" && <input type="date" name="from" defaultValue={from} aria-label="From" className={`${inputBase} w-auto`} />}
        {tab !== "check" && <input type="date" name="to" defaultValue={to} aria-label={tab === "ageing" ? "As of" : "To"} className={`${inputBase} w-auto`} />}
        {tab !== "check" && <button className={btnGhost}>Show</button>}
      </form>
      <Section flush>{body}</Section>
    </div>
  );
}
