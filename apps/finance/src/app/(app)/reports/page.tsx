import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dimensions } from "@/lib/ledger";
import { loadReport, parseParams, REPORTS, AS_ON_KEYS, PAGE_ROWS, DAY_KINDS as KINDS, type Report } from "@/lib/reports";
import { todayIST, fyOf, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, inputBase, btnGhost, linkCls, Status } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { safeBack, withBack, backLabel } from "@/lib/back";

export const metadata = { title: "Reports" };

type Sp = Record<string, string | undefined>;
export default async function Reports({ searchParams }: { searchParams: Promise<Sp> }) {
  const { db, org } = await requireBooks();
  const sp = await searchParams;
  const { key, p } = parseParams(sp);
  const today = todayIST();
  const needsAccount = key === "ledger" || key === "cash" || key === "bank";
  const asOn = AS_ON_KEYS.includes(key);
  const l = loose(db);

  const [dims, accts, parties, camps] = await Promise.all([
    dimensions(db, org.id),
    needsAccount ? l.from("account").select("id, code, name, account_type").eq("org_id", org.id).eq("is_group", false).order("code").limit(2000) : Promise.resolve({ data: [] }),
    key === "ledger" ? l.from("party").select("id, name").eq("org_id", org.id).order("name").limit(2000) : Promise.resolve({ data: [] }),
    l.rpc("campus_options", { p_org: org.id }),
  ]);
  // 0895: books that keep several campuses can split income and expense by campus
  const campuses = (camps.data ?? []) as { id: number; name: string }[];
  const byCampus = campuses.length > 1;
  let report: Report;
  let failed: string | null = null;
  try { report = await loadReport(db, org.id, key, p); } catch (e) { failed = e instanceof Error ? e.message : "Could not run the report."; report = { title: "", sub: "", head: [], rows: [] }; }

  const qs = (extra: Record<string, string> = {}) => {
    const all: Record<string, string | undefined> = { ...sp, r: key, ...extra };
    return new URLSearchParams(Object.entries(all).filter((e): e is [string, string] => !!e[1])).toString();
  };
  // drill-down: every link out of the table carries this page (with its filters) so the browser can come back to exactly this view
  const here = `/reports?${qs()}`;
  const cameFrom = safeBack(sp.back);
  const accounts = ((accts.data ?? []) as { id: number; code: string; name: string; account_type: string | null }[]).filter((a) => key === "ledger" || a.account_type === key);
  const showCc = (key === "pl" || key === "ledger") && dims.costCentres.length > 0;
  const showFund = (key === "pl" || key === "ledger" || key === "cc") && dims.funds.length > 0;

  return (
    <div>
      {cameFrom && <p className="no-print mb-2 text-[13px]"><Link href={cameFrom} className="text-cx-link hover:underline">&larr; {backLabel(cameFrom)}</Link></p>}
      <style>{`@media print { header, nav, aside, .no-print { display: none !important; } body { background: #fff; } }`}</style>
      <PageHeader title="Reports" sub={asOn ? `As on ${fmtDate(p.to)}` : `${fmtDate(p.from)} to ${fmtDate(p.to)}`}>
        {!failed && report.rows.length > 0 && (
          <span className="no-print flex gap-2">
            <Link href={`/reports/csv?${qs()}`} className={btnGhost} prefetch={false}>Download CSV</Link>
            <PrintButton />
          </span>
        )}
      </PageHeader>

      <div className="no-print mb-3 flex flex-wrap gap-1 border-b border-cx-line">
        {REPORTS.filter(([k]) => k !== "campus" || byCampus).map(([k, label]) => (
          <Link key={k} href={`/reports?${new URLSearchParams({ r: k, from: p.from, to: p.to, ...(k === key && p.fmt === "trust" ? { fmt: "trust" } : {}) })}`}
            className={`-mb-px border-b-2 px-3 py-2 text-[13.5px] ${k === key ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{label}</Link>
        ))}
      </div>

      <form className="no-print mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="r" value={key} />
        {!asOn && <><label htmlFor="from" className="text-[13px] text-cx-muted">From</label><input id="from" name="from" type="date" defaultValue={p.from} className={`${inputBase} w-auto`} /></>}
        <label htmlFor="to" className="text-[13px] text-cx-muted">{asOn ? "As on" : "To"}</label>
        <input id="to" name="to" type="date" defaultValue={p.to} className={`${inputBase} w-auto`} />
        {needsAccount && (
          <>
            <label htmlFor="account" className="sr-only">Account</label>
            <select id="account" name="account" defaultValue={p.account ?? ""} className={`${inputBase} w-auto max-w-[240px]`}>
              <option value="">{key === "ledger" ? "Choose an account" : `All ${key} accounts`}</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
          </>
        )}
        {key === "ledger" && (
          <select name="party" aria-label="Customer or vendor" defaultValue={p.party ?? ""} className={`${inputBase} w-auto max-w-[200px]`}>
            <option value="">Any customer or vendor</option>
            {((parties.data ?? []) as { id: number; name: string }[]).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
        {showCc && (
          <select name="cc" aria-label="Cost centre" defaultValue={p.cc ?? ""} className={`${inputBase} w-auto max-w-[180px]`}>
            <option value="">All cost centres</option>{dims.costCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {byCampus && (key === "pl" || key === "ledger") && (
          <select name="campus" aria-label="Campus" defaultValue={p.campus ?? ""} className={`${inputBase} w-auto max-w-[200px]`}>
            <option value="">All campuses</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="0">No campus</option>
          </select>
        )}
        {showFund && (
          <select name="fund" aria-label="Fund" defaultValue={p.fund ?? ""} className={`${inputBase} w-auto max-w-[180px]`}>
            <option value="">All funds</option>{dims.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        {(key === "pl" || key === "bs") && (
          <select name="fmt" aria-label="Format" defaultValue={p.fmt} className={`${inputBase} w-auto`}>
            <option value="standard">{key === "pl" ? "Profit and loss" : "Standard"}</option><option value="trust">{key === "pl" ? "Income and expenditure (trust)" : "Trust format (corpus and funds)"}</option>
          </select>
        )}
        {key === "pl" && <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="prev" value="1" defaultChecked={p.prev} className="h-4 w-4 accent-cx-text" /> Compare with last year</label>}
        {key === "day" && (
          <select name="kind" aria-label="Type" defaultValue={sp.kind ?? ""} className={`${inputBase} w-auto`}>
            <option value="">All types</option>
            {KINDS.map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}
          </select>
        )}
        <button className={btnGhost}>Show</button>
        <Link href={`/reports?r=${key}&from=${fyOf(today).start}&to=${today}`} className="text-[13px] text-cx-link hover:underline">This financial year</Link>
      </form>

      <Section flush>
        {failed ? <p role="alert" className="px-5 py-6 text-[13.5px] text-cx-bad">{failed}</p> : <ReportTable r={report} back={here} />}
        {!failed && (report.truncated || p.page > 1) && (
          <div className="no-print flex items-center justify-between border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">
            <span>Rows {(p.page - 1) * PAGE_ROWS + 1} to {(p.page - 1) * PAGE_ROWS + report.rows.length}</span>
            <span className="flex gap-2">
              {p.page > 1 && <Link href={`/reports?${qs({ page: String(p.page - 1) })}`} className={btnGhost}>Previous</Link>}
              {report.truncated && <Link href={`/reports?${qs({ page: String(p.page + 1) })}`} className={btnGhost}>Next</Link>}
            </span>
          </div>
        )}
      </Section>
      {!failed && report.note && <p className="mt-3 text-[13px]"><Status tone={/Out of balance|differ/.test(report.note) ? "bad" : "ok"}>{report.note}</Status></p>}
      <p className="mt-2 text-[12px] text-cx-faint">Ask your chartered accountant to confirm these layouts before you file.</p>
    </div>
  );
}

function ReportTable({ r, back }: { r: Report; back: string }) {
  if (!r.rows.length) return <Empty>{r.sub === "Choose an account" ? "Choose an account above." : "Nothing in this period."}</Empty>;
  const linkCol = Math.max(0, r.head.findIndex((x) => !x.right && x.label !== "" && x.label !== "Date" && x.label !== "Code"));
  return (
    <div className="overflow-x-auto">
      <div className="hidden px-5 py-3 print:block"><p className="text-[16px] font-semibold">{r.title}</p><p className="text-[12px]">{r.sub}</p></div>
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="border-b border-cx-line text-left">
            {r.head.map((h, i) => <th key={i} scope="col" className={`whitespace-nowrap px-3 py-2.5 text-[12.5px] font-medium text-cx-muted first:pl-5 last:pr-5 ${h.right ? "text-right" : ""}`}>{h.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-cx-line">
          {r.rows.map((row, i) => (
            <tr key={i} className={row.kind === "total" ? "bg-cx-raised font-semibold text-cx-text" : row.kind === "section" ? "bg-cx-raised/60 font-medium text-cx-text" : ""}>
              {row.cells.map((c, j) => {
                const h = r.head[j];
                const text = c == null ? "" : typeof c === "number" ? (h?.money ? amt(c) : String(c)) : c;
                const cls = `px-3 py-2 align-top first:pl-5 last:pr-5 ${h?.right ? "text-right tabular-nums" : ""} ${row.kind ? "" : "text-cx-text-2"}`;
                const content = row.href && j === linkCol
                  ? <Link href={withBack(row.href, back)} className={row.kind ? "" : linkCls}>{text}</Link> : text;
                return <td key={j} className={cls} style={typeof c === "string" && /^ {2}/.test(c) ? { paddingLeft: 32, whiteSpace: "pre" } : undefined}>{content}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
