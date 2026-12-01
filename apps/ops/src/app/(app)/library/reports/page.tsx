/* eslint-disable @typescript-eslint/no-explicit-any */
import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs, money } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputBase, btnGhost } from "@/components/ui";
import { addDays, fmtDate, todayIST } from "@/lib/format";

export const metadata = { title: "Library reports" };

const day = (v: string | undefined, d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : d);

// Numbers for a period (one branch, or every branch for a head), and CSV downloads of the lists.
export default async function LibraryReports({ searchParams }: { searchParams: Promise<{ u?: string; from?: string; to?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await libScope(sp);
  const to = day(sp.to, todayIST()); const from = day(sp.from, addDays(to, -29));
  const every = sp.all === "1" && s.branches.length > 1;
  const branchId = every ? null : s.branch?.id ?? null;
  const { data } = s.branch ? await s.ldb.rpc("ops_lib_report", { p_branch: branchId, p_from: from, p_to: to }) : { data: null };
  const r = (data ?? {}) as any;
  const bq = branchId ? `u=${branchId}&` : "";
  const csv = (what: string, label: string) => <a className={btnGhost} href={`/library/export?${bq}what=${what}`}>{label}</a>;
  return (
    <>
      <PageHeader title="Library reports" sub="Loans, returns, fines and visits for a period. Downloads open in a spreadsheet." />
      <UnitSwitch units={s.branches} current={every ? null : s.branch?.id ?? null} base="/library/reports" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/reports" qs={s.qs} />
      <form action="/library/reports" className="mb-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="u" value={s.branch?.id ?? ""} />
        <label className="text-[13px] text-cx-text-2">From <input type="date" name="from" defaultValue={from} className={inputBase} /></label>
        <label className="text-[13px] text-cx-text-2">to <input type="date" name="to" defaultValue={to} className={inputBase} /></label>
        {s.branches.length > 1 && <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="all" value="1" defaultChecked={every} /> Every branch</label>}
        <button className={btnGhost}>Show</button>
      </form>
      {!data ? <Section><Empty>{s.branch ? "Choose a period of up to 400 days." : "No library branch is assigned to you yet."}</Empty></Section> : (
        <>
          <p className="mb-2 text-[13px] text-cx-muted">{fmtDate(from)} to {fmtDate(to)} · {every ? "every branch" : s.branch?.name}</p>
          <div className={kpiStrip}>
            <Kpi label="Lent" value={r.issued ?? 0} sub={`${r.members ?? 0} members`} />
            <Kpi label="Returned" value={r.returned ?? 0} sub={`${r.returned_late ?? 0} late`} />
            <Kpi label="Fines charged" value={money(r.fines_charged)} sub={`${money(r.fines_collected)} collected · ${money(r.fines_waived)} waived`} />
            <Kpi label="Door visits" value={r.visits ?? 0} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section flush title="Most lent">
              {!(r.top_titles ?? []).length ? <Empty>Nothing lent in this period.</Empty> : (
                <Table head={[{ label: "Title" }, { label: "Accession" }, { label: "Times", right: true }]}>
                  {(r.top_titles as any[]).map((t, i) => <tr key={i}><td className={td}>{t.title}</td><td className={td}>{t.accession_no}</td><td className={`${td} text-right tabular-nums`}>{t.n}</td></tr>)}
                </Table>
              )}
            </Section>
            <Section flush title="By category">
              {!(r.by_category ?? []).length ? <Empty>Nothing lent in this period.</Empty> : (
                <Table head={[{ label: "Category" }, { label: "Loans", right: true }]}>
                  {(r.by_category as any[]).map((t, i) => <tr key={i}><td className={td}>{t.category}</td><td className={`${td} text-right tabular-nums`}>{t.n}</td></tr>)}
                </Table>
              )}
            </Section>
          </div>
        </>
      )}
      <div className="mt-4">
        <Section title="Download lists (CSV)" desc="Current lists, not limited to the period above.">
          <div className="flex flex-wrap gap-2">
            {csv("open", "Books out now")}{csv("overdue", "Overdue")}{csv("fines", "Fines to collect")}{csv("returned", "Returned, last 60 days")}
            {branchId && <a className={btnGhost} href={`/library/export?u=${branchId}&what=visits&d=${to}`}>Door log for {fmtDate(to)}</a>}
          </div>
        </Section>
      </div>
    </>
  );
}
