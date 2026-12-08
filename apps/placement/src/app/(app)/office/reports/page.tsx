import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly, todayIST } from "@/lib/format";
import { lpa } from "@/lib/offer";
import { TIER_LABEL } from "@/lib/policy";
import { LABELS, label, type Group, type NirfRow, type Placement } from "@/lib/reports";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, Status, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveOutcome, addExam, deleteExam, saveReportConfig } from "./actions";

export const metadata = { title: "Placement reports" };
export const dynamic = "force-dynamic";

const TABS = [["overview", "Overview"], ["programmes", "By programme"], ["batches", "By batch"], ["companies", "Companies"], ["unplaced", "Unplaced"], ["recruiters", "Repeat recruiters"],
  ["drives", "Drives"], ["nirf", "NIRF graduation outcomes"], ["naac", "NAAC 5.2"], ["outcomes", "Outcomes and exams"], ["settings", "Report settings"]] as const;
const EXAMS = ["NET", "SLET", "GATE", "GMAT", "CAT", "GRE", "JAM", "IELTS", "TOEFL", "Civil Services", "State Government", "Other"];
const NOTE = "Supporting data for your own submission, not a compliance claim. Verify every figure against the current NIRF data capture sheet and the NAAC manual before you submit.";
const pct = (v: number | null | undefined) => (v == null ? "-" : `${v}%`);
const n0 = (v: unknown) => Number(v ?? 0);

function GroupTable({ title, rows, exportKey, batch }: { title: string; rows: Group[]; exportKey?: string; batch: number | null }) {
  return (
    <Section title={title} flush right={exportKey ? <a className="text-[13px] text-cx-link hover:underline" href={`/api/report-export?kind=${exportKey}${batch ? `&batch=${batch}` : ""}`}>CSV</a> : undefined}>
      {rows.length ? (
        <Table head={[{ label: "Group" }, { label: "Students", right: true }, { label: "Placed", right: true }, { label: "Higher studies", right: true }, { label: "Opted out", right: true }, { label: "Placement %", right: true }, { label: "Median CTC", right: true }, { label: "Highest", right: true }]}>
          {rows.map((r) => (
            <tr key={r.k}><td className={td}>{r.k}</td><td className={`${td} text-right tabular-nums`}>{r.n}</td><td className={`${td} text-right tabular-nums`}>{r.placed}</td>
              <td className={`${td} text-right tabular-nums`}>{r.higher}</td><td className={`${td} text-right tabular-nums`}>{r.opted}</td><td className={`${td} text-right tabular-nums`}>{pct(r.pct)}</td>
              <td className={`${td} text-right tabular-nums`}>{lpa(r.med)}</td><td className={`${td} text-right tabular-nums`}>{lpa(r.mx)}</td></tr>
          ))}
        </Table>
      ) : <Empty>No students in this batch.</Empty>}
    </Section>
  );
}

type Batch = { batch: number; n: number; placed: number; higher: number; opted: number; entre: number; pct: number | null; med: number | null; mean: number | null; mx: number | null; salaries: number };
type Naac = { outgoing: number; placed_count: number; higher_count: number; exam_count: number; names_hidden: boolean;
  placed: { name: string; roll: string; programme: string | null; employer: string | null; package: number | null; verified: boolean }[];
  higher_studies: { name: string; roll: string; programme: string | null; institution: string | null; programme_admitted: string | null; verified: boolean }[];
  exams: { name: string; roll: string; programme: string | null; exam: string; reg_number: string | null; verified: boolean }[];
  by_programme: { programme: string; outgoing: number; placed: number; higher_studies: number }[] };

export default async function Reports({ searchParams }: { searchParams: Promise<{ tab?: string; batch?: string; year?: string; from?: string; to?: string; show?: string }> }) {
  const sp = await searchParams;
  const { db, org, isHead, isStaff, isFaculty, readOnly, role } = await requireOffice();
  // a viewer reads counts only; named lists follow the student scope (database: plc._g_names)
  const isViewer = role === "viewer";
  const l = loose(db);
  const tab = TABS.some((t) => t[0] === sp.tab) ? sp.tab! : "overview";
  const today = todayIST();
  const thisYear = Number(today.slice(0, 4));
  const batch = sp.batch === "all" ? null : Number(sp.batch) || thisYear;
  const year = Number(sp.year) || thisYear;
  // the effective formula: the active placement policy decides "opted out", the report setting is the fallback (plc.report_settings)
  const { data: cfgRow } = await l.rpc("report_settings", { p_org: org.id });
  const cfg = (cfgRow ?? { subtract_higher_studies: true, exclude_opted_out: true, exclude_opted_out_report: true, opted_source: "report", policy_name: null, labels: {} }) as {
    subtract_higher_studies: boolean; exclude_opted_out: boolean; exclude_opted_out_report: boolean; opted_source: "policy" | "report"; policy_name: string | null; labels: Record<string, string> };
  const optedNote = cfg.opted_source === "policy" ? ` Opted-out students: set by the active placement policy${cfg.policy_name ? ` (${cfg.policy_name})` : ""}.` : " Opted-out students: set by the report setting (no active policy sets it).";
  const batchForm = (
    <form className="mb-4 flex flex-wrap items-end gap-2"><input type="hidden" name="tab" value={tab} />
      <div><label className={labelCls} htmlFor="rb">Graduating batch</label><input id="rb" name="batch" defaultValue={batch ?? "all"} className={`${inputBase} w-24`} /></div>
      <button className={btnGhost}>Show</button>
      <span className="text-[12.5px] text-cx-muted">Type &ldquo;all&rdquo; for every batch.</span>
    </form>
  );

  let body: React.ReactNode = null;
  if (tab === "overview" || tab === "programmes" || tab === "companies") {
    const { data, error } = await l.rpc("report_placement", { p_org: org.id, p_batch: batch });
    const p = data as Placement | null;
    if (error || !p) body = <Empty>{friendly(error?.message)}</Empty>;
    else if (tab === "overview") {
      const t = p.total;
      body = (
        <>
          {batchForm}
          <div className={kpiStrip}>
            <Kpi label="Students" value={n0(t?.n)} />
            <Kpi label="Placed" value={n0(t?.placed)} sub={`placement ${pct(t?.pct)}`} />
            <Kpi label="Higher studies" value={n0(t?.higher)} />
            <Kpi label="Opted out" value={n0(t?.opted)} />
            <Kpi label="Median CTC" value={lpa(t?.med)} sub={`${n0(t?.salaries)} verified offers`} />
            <Kpi label="Average CTC" value={lpa(t?.mean ? Math.round(t.mean) : null)} />
            <Kpi label="Highest / lowest" value={lpa(t?.mx)} sub={t?.mn ? `lowest ${lpa(t.mn)}` : undefined} />
          </div>
          <p className="mb-4 text-[12.5px] text-cx-muted">Placement % = placed / (students{p.config.subtract_higher_studies ? " - higher studies" : ""}{p.config.exclude_opted_out ? " - opted out" : ""}).{optedNote} Salary figures use only accepted or joined offers whose letter the office verified ({n0(p.offers.unverified_accepted)} accepted offers still unverified). Change the formula under Report settings.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            {p.funnel && (
              <Section title="Season funnel" desc="Students, not applications">
                <Table head={[{ label: "Stage" }, { label: "Students", right: true }]}>
                  {([["In the batch", p.funnel.students], ["Applied to a drive", p.funnel.registered], ["Shortlisted", p.funnel.shortlisted], ["Received an offer", p.funnel.offered], ["Placed", p.funnel.placed]] as [string, number][]).map(([k, v]) => <tr key={k}><td className={td}>{k}</td><td className={`${td} text-right tabular-nums`}>{v}</td></tr>)}
                </Table>
              </Section>
            )}
            <Section title="Offers">
              <Table head={[{ label: "" }, { label: "Count", right: true }]}>
                {([["Issued", p.offers.issued], ["Accepted (incl. joined and not joined)", p.offers.accepted], ["Joined", p.offers.joined], ["Did not join", p.offers.reneged], ["Declined", p.offers.declined], ["Waiting for the student", p.offers.pending], ["Pre-placement offers", p.offers.ppo], ["Internship offers", p.offers.internships]] as [string, number][]).map(([k, v]) => <tr key={k}><td className={td}>{k}</td><td className={`${td} text-right tabular-nums`}>{v}</td></tr>)}
              </Table>
              <p className="mt-2 text-[12.5px] text-cx-muted">Offer to join: {p.offers.accepted ? `${Math.round((100 * p.offers.joined) / p.offers.accepted)}%` : "-"} of accepted offers confirmed as joined.</p>
            </Section>
            <Section title="Placed students by tier" flush>
              {p.by_tier.length ? <Table head={[{ label: "Tier" }, { label: "Students", right: true }]}>{p.by_tier.map((r) => <tr key={r.k ?? "none"}><td className={td}>{TIER_LABEL[r.k ?? ""] ?? "Not set"}</td><td className={`${td} text-right tabular-nums`}>{r.n}</td></tr>)}</Table> : <Empty>Nobody placed yet.</Empty>}
            </Section>
            <Section title={`One-offer check (policy allows ${p.config.max_offers})`} flush>
              {p.one_offer_exception_count ? (p.one_offer_exceptions.length ? (
                <Table head={[{ label: "Student" }, { label: "Accepted offers", right: true }]}>{p.one_offer_exceptions.map((r) => <tr key={r.id}><td className={td}>{r.name} <span className="text-cx-faint">{r.roll}</span></td><td className={`${td} text-right tabular-nums`}>{r.accepted}</td></tr>)}</Table>
              ) : <p className="px-5 py-3 text-[13.5px] text-cx-text-2">{p.one_offer_exception_count} students hold more offers than the policy allows. Names are shown to the office only.</p>) : <Empty>Every placed student holds no more offers than the policy allows (upgrades and exceptions show here).</Empty>}
            </Section>
          </div>
        </>
      );
    } else if (tab === "programmes") {
      body = (<>{batchForm}<div className="space-y-4"><GroupTable title="By programme" rows={p.by_programme} exportKey="programme" batch={batch} /><GroupTable title="By branch" rows={p.by_branch} batch={batch} /><GroupTable title="By campus" rows={p.by_campus} batch={batch} /></div></>);
    } else {
      body = (
        <>{batchForm}
          <Section title="Company-wise hires" flush right={<a className="text-[13px] text-cx-link hover:underline" href={`/api/report-export?kind=companies${batch ? `&batch=${batch}` : ""}`}>CSV</a>}>
            {p.companies.length ? (
              <Table head={[{ label: "Company" }, { label: "Offers", right: true }, { label: "Hires", right: true }, { label: "Joined", right: true }, { label: "Median CTC", right: true }]}>
                {p.companies.map((c) => <tr key={c.company}><td className={td}>{c.company}</td><td className={`${td} text-right tabular-nums`}>{c.offers}</td><td className={`${td} text-right tabular-nums`}>{c.hires}</td><td className={`${td} text-right tabular-nums`}>{c.joined}</td><td className={`${td} text-right tabular-nums`}>{lpa(c.median_ctc)}</td></tr>)}
              </Table>
            ) : <Empty>No offers yet.</Empty>}
          </Section>
        </>
      );
    }
  } else if (tab === "batches") {
    const to = Number(sp.to) || thisYear + 1, from = Number(sp.from) || to - 4;
    const { data, error } = await l.rpc("report_batches", { p_org: org.id, p_from: from, p_to: to });
    const rows = (data ?? []) as Batch[];
    body = (<>
      <form className="mb-4 flex flex-wrap items-end gap-2"><input type="hidden" name="tab" value="batches" />
        <div><label className={labelCls} htmlFor="bf">From batch</label><input id="bf" name="from" defaultValue={from} className={`${inputBase} w-24`} /></div>
        <div><label className={labelCls} htmlFor="bt">To batch</label><input id="bt" name="to" defaultValue={to} className={`${inputBase} w-24`} /></div>
        <button className={btnGhost}>Show</button><span className="text-[12.5px] text-cx-muted">Up to 15 batches.</span>
      </form>
      <Section title="Batch-wise placement across years" desc={`Placement % uses the same formula as the overview.${optedNote}`} flush
        right={<a className="text-[13px] text-cx-link hover:underline" href={`/api/report-export?kind=batches&from=${from}&to=${to}`}>CSV</a>}>
        {error ? <Empty>{friendly(error.message)}</Empty> : rows.length ? (
          <Table head={[{ label: "Batch" }, { label: "Students", right: true }, { label: "Placed", right: true }, { label: "Higher studies", right: true }, { label: "Opted out", right: true }, { label: "Placement %", right: true }, { label: "Median CTC", right: true }, { label: "Highest", right: true }]}>
            {rows.map((r) => <tr key={r.batch}><td className={td}>{r.batch}</td><td className={`${td} text-right tabular-nums`}>{r.n}</td><td className={`${td} text-right tabular-nums`}>{r.placed}</td>
              <td className={`${td} text-right tabular-nums`}>{r.higher}</td><td className={`${td} text-right tabular-nums`}>{r.opted}</td><td className={`${td} text-right tabular-nums`}>{pct(r.pct)}</td>
              <td className={`${td} text-right tabular-nums`}>{lpa(r.med)}</td><td className={`${td} text-right tabular-nums`}>{lpa(r.mx)}</td></tr>)}
          </Table>
        ) : <Empty>No students in these batches.</Empty>}
      </Section></>);
  } else if (tab === "unplaced" && isViewer) {
    const { data } = await l.rpc("report_unplaced_counts", { p_org: org.id, p_batch: batch });
    const rows = (data ?? []) as { programme: string; unplaced: number }[];
    body = (<>{batchForm}
      <Section title="Not placed, not in higher studies" desc="Counts by programme. Names are shown to the placement office only." flush
        right={<a className="text-[13px] text-cx-link hover:underline" href={`/api/report-export?kind=unplaced${batch ? `&batch=${batch}` : ""}`}>CSV</a>}>
        {rows.length ? <Table head={[{ label: "Programme" }, { label: "Students", right: true }]}>{rows.map((r) => <tr key={r.programme}><td className={td}>{r.programme}</td><td className={`${td} text-right tabular-nums`}>{r.unplaced}</td></tr>)}</Table> : <Empty>Everyone in this batch has an outcome.</Empty>}
      </Section></>);
  } else if (tab === "unplaced") {
    const { data } = await l.rpc("report_unplaced", { p_org: org.id, p_batch: batch, p_limit: 500 });
    const rows = (data ?? []) as { id: number; full_name: string; roll_number: string; programme: string | null; branch: string | null; status: string; offers: number }[];
    body = (<>{batchForm}
      <Section title="Not placed, not in higher studies" desc="Active or graduated students without an accepted offer or a recorded outcome. At most 500." flush
        right={<a className="text-[13px] text-cx-link hover:underline" href={`/api/report-export?kind=unplaced${batch ? `&batch=${batch}` : ""}`}>CSV</a>}>
        {rows.length ? <Table head={[{ label: "Student" }, { label: "Programme" }, { label: "Branch" }, { label: "Offers received", right: true }]}>{rows.map((r) => <tr key={r.id}><td className={td}>{r.full_name} <span className="text-cx-faint">{r.roll_number}</span></td><td className={td}>{r.programme}</td><td className={td}>{r.branch}</td><td className={`${td} text-right tabular-nums`}>{r.offers}</td></tr>)}</Table> : <Empty>Everyone in this batch has an outcome.</Empty>}
      </Section></>);
  } else if (tab === "recruiters") {
    const { data, error } = await l.rpc("report_recruiters", { p_org: org.id, p_years: 5 });
    const r = data as { years: number[]; rows: { company: string; years: number; by_year: Record<string, number>; offers: number }[] } | null;
    body = error || !r ? <Empty>{friendly(error?.message)}</Empty> : (
      <Section title="Companies by academic year" desc="Offers per academic year (June to May); companies that come back year after year first." flush>
        {r.rows.length ? (
          <Table head={[{ label: "Company" }, { label: "Years", right: true }, ...r.years.map((y) => ({ label: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, right: true })), { label: "Offers", right: true }]}>
            {r.rows.map((x) => <tr key={x.company}><td className={td}>{x.company}</td><td className={`${td} text-right tabular-nums`}>{x.years}</td>{r.years.map((y) => <td key={y} className={`${td} text-right tabular-nums`}>{x.by_year[String(y)] ?? ""}</td>)}<td className={`${td} text-right tabular-nums`}>{x.offers}</td></tr>)}
          </Table>
        ) : <Empty>No offers in these years.</Empty>}
      </Section>
    );
  } else if (tab === "drives") {
    const { data, error } = await l.rpc("report_drives", { p_org: org.id, p_from: null, p_to: null });
    const rows = (data ?? []) as { drive_id: number; title: string; company: string; status: string; starts: string | null; registered: number; shortlisted: number; offers: number; hires: number }[];
    body = error ? <Empty>{friendly(error.message)}</Empty> : (
      <Section title="Drive-wise results" desc="Latest 300 drives." flush>
        {rows.length ? <Table head={[{ label: "Drive" }, { label: "Starts" }, { label: "Registered", right: true }, { label: "Shortlisted", right: true }, { label: "Offers", right: true }, { label: "Hires", right: true }]}>
          {rows.map((d) => <tr key={d.drive_id}><td className={td}>{d.title} <span className="text-cx-faint">{d.company}</span></td><td className={td}>{d.starts ?? ""}</td><td className={`${td} text-right tabular-nums`}>{d.registered}</td><td className={`${td} text-right tabular-nums`}>{d.shortlisted}</td><td className={`${td} text-right tabular-nums`}>{d.offers}</td><td className={`${td} text-right tabular-nums`}>{d.hires}</td></tr>)}
        </Table> : <Empty>No drives yet.</Empty>}
      </Section>
    );
  } else if (tab === "nirf") {
    const { data, error } = await l.rpc("nirf_outcomes", { p_org: org.id, p_year: year });
    const rows = (data ?? []) as NirfRow[];
    const lb = cfg.labels;
    body = (
      <div className="space-y-4">
        <p role="note" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2">{NOTE}</p>
        <form className="flex flex-wrap items-end gap-2"><input type="hidden" name="tab" value="nirf" />
          <div><label className={labelCls} htmlFor="ny">Graduating year</label><input id="ny" name="year" defaultValue={year} className={`${inputBase} w-24`} /></div>
          <button className={btnGhost}>Show</button><a className={btnGhost} href={`/api/report-export?kind=nirf&year=${year}`}>CSV</a></form>
        <Section title={label(lb, "nirf_title")} desc={`Graduating batch ${year}. Placement % uses your report setting.`} flush>
          {error ? <Empty>{friendly(error.message)}</Empty> : rows.length ? (
            <Table head={[{ label: "Programme" }, { label: label(lb, "nirf_graduating"), right: true }, { label: label(lb, "nirf_placed"), right: true }, { label: label(lb, "nirf_higher"), right: true }, { label: label(lb, "nirf_median"), right: true }, { label: "Placement %", right: true }]}>
              {rows.map((r) => <tr key={r.programme}><td className={td}>{r.programme}</td><td className={`${td} text-right tabular-nums`}>{r.graduating}</td><td className={`${td} text-right tabular-nums`}>{r.placed}</td><td className={`${td} text-right tabular-nums`}>{r.higher_studies}</td>
                <td className={`${td} text-right tabular-nums`}>{r.median_salary != null ? Number(r.median_salary).toLocaleString("en-IN") : "-"}<div className="text-[11.5px] text-cx-faint">{r.salaries_counted} verified</div></td><td className={`${td} text-right tabular-nums`}>{pct(r.placement_pct)}</td></tr>)}
            </Table>
          ) : <Empty>No students with this graduating year.</Empty>}
        </Section>
      </div>
    );
  } else if (tab === "naac") {
    // On screen: counts always; the named 5.2 tables when asked (each showing is an access-log entry, like a download). Viewers get counts only.
    const showLists = sp.show === "1" && !isViewer;
    const { data: nd, error: ne } = showLists || isViewer ? await l.rpc("naac_52", { p_org: org.id, p_year: year }) : { data: null, error: null };
    const nv = nd as Naac | null;
    const seen = (b: boolean) => <Status tone={b ? "ok" : "warn"}>{b ? "seen" : "not seen"}</Status>;
    body = (
      <div className="space-y-4">
        <p role="note" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2">{NOTE}</p>
        <form className="flex flex-wrap items-end gap-2"><input type="hidden" name="tab" value="naac" />
          <div><label className={labelCls} htmlFor="ay">Year</label><input id="ay" name="year" defaultValue={year} className={`${inputBase} w-24`} /></div>
          <button className={btnGhost}>Show</button>
          {!isViewer && !showLists && <a className={btnGhost} href={`/office/reports?tab=naac&year=${year}&show=1`}>Show the 5.2 tables on screen (logged)</a>}</form>
        {ne && <Empty>{friendly(ne.message)}</Empty>}
        {nv && (
          <Section title="Counts" desc={nv.names_hidden ? "Names are shown to the placement office only." : undefined} flush>
            <Table head={[{ label: "Programme" }, { label: "Outgoing", right: true }, { label: "Placed", right: true }, { label: "Higher studies", right: true }]}>
              {nv.by_programme.map((r) => <tr key={r.programme}><td className={td}>{r.programme}</td><td className={`${td} text-right tabular-nums`}>{r.outgoing}</td><td className={`${td} text-right tabular-nums`}>{r.placed}</td><td className={`${td} text-right tabular-nums`}>{r.higher_studies}</td></tr>)}
              <tr><td className={`${td} font-medium`}>All</td><td className={`${td} text-right tabular-nums`}>{nv.outgoing}</td><td className={`${td} text-right tabular-nums`}>{nv.placed_count}</td><td className={`${td} text-right tabular-nums`}>{nv.higher_count}</td></tr>
            </Table>
            <p className="px-5 py-2 text-[12.5px] text-cx-muted">Students qualifying in examinations in {year}: {nv.exam_count}.</p>
          </Section>
        )}
        {nv && showLists && (<>
          <Section title={label(cfg.labels, "naac_521")} flush>{nv.placed.length ? <Table head={[{ label: "Name" }, { label: "Programme" }, { label: "Employer" }, { label: "Package (Rs per year)", right: true }, { label: "Package proof" }]}>
            {nv.placed.slice(0, 300).map((r, i) => <tr key={`p${i}`}><td className={td}>{r.name} <span className="text-cx-faint">{r.roll}</span></td><td className={td}>{r.programme}</td><td className={td}>{r.employer}</td><td className={`${td} text-right tabular-nums`}>{r.package != null ? Number(r.package).toLocaleString("en-IN") : ""}</td><td className={td}>{seen(r.verified)}</td></tr>)}
          </Table> : <Empty>No placed students in this batch.</Empty>}</Section>
          <Section title={label(cfg.labels, "naac_522")} flush>{nv.higher_studies.length ? <Table head={[{ label: "Name" }, { label: "Programme graduated from" }, { label: "Institution joined" }, { label: "Programme admitted to" }, { label: "Proof" }]}>
            {nv.higher_studies.slice(0, 300).map((r, i) => <tr key={`h${i}`}><td className={td}>{r.name} <span className="text-cx-faint">{r.roll}</span></td><td className={td}>{r.programme}</td><td className={td}>{r.institution}</td><td className={td}>{r.programme_admitted}</td><td className={td}>{seen(r.verified)}</td></tr>)}
          </Table> : <Empty>None recorded.</Empty>}</Section>
          <Section title={label(cfg.labels, "naac_523")} flush>{nv.exams.length ? <Table head={[{ label: "Name" }, { label: "Programme" }, { label: "Examination" }, { label: "Registration" }, { label: "Proof" }]}>
            {nv.exams.slice(0, 300).map((r, i) => <tr key={`e${i}`}><td className={td}>{r.name} <span className="text-cx-faint">{r.roll}</span></td><td className={td}>{r.programme}</td><td className={td}>{r.exam}</td><td className={td}>{r.reg_number}</td><td className={td}>{seen(r.verified)}</td></tr>)}
          </Table> : <Empty>None recorded for {year}.</Empty>}</Section>
          <p className="text-[12.5px] text-cx-muted">At most 300 rows per table on screen; the CSV files have all rows.</p>
        </>)}
        <Section title="Downloads" desc={isViewer ? "Counts only." : "The lists name students, so each download is recorded in the access log."}>
          <ul className="space-y-2 text-[13.5px]">
            {!isViewer && <>
              <li><a className="text-cx-link hover:underline" href={`/api/report-export?kind=naac_521&year=${year}`}>{label(cfg.labels, "naac_521")} (CSV)</a></li>
              <li><a className="text-cx-link hover:underline" href={`/api/report-export?kind=naac_522&year=${year}`}>{label(cfg.labels, "naac_522")} (CSV)</a></li>
              <li><a className="text-cx-link hover:underline" href={`/api/report-export?kind=naac_523&year=${year}`}>{label(cfg.labels, "naac_523")} (CSV)</a></li>
            </>}
            <li><a className="text-cx-link hover:underline" href={`/api/report-export?kind=naac_summary&year=${year}`}>Counts by programme (CSV)</a></li>
          </ul>
          <p className="mt-3 text-[12.5px] text-cx-muted">5.2.1 lists placed students of the graduating batch with employer and package; 5.2.2 those who went on to higher studies (record them under Outcomes and exams); 5.2.3 exam qualifications recorded for that year. Confirm columns against the current SSR manual.</p>
        </Section>
      </div>
    );
  } else if (tab === "outcomes") {
    const canWrite = (isStaff || isFaculty) && !readOnly;
    const { data: ex } = await l.from("exam_qualification").select("id, exam, exam_other, year, reg_number, verified, student:student(full_name, roll_number)").eq("org_id", org.id).eq("year", year).order("exam").limit(300);
    const exams = (ex ?? []) as { id: number; exam: string; exam_other: string | null; year: number; reg_number: string | null; verified: boolean; student: { full_name: string; roll_number: string } | null }[];
    body = (
      <div className="space-y-4">
        {canWrite && (
          <Section title="Record an outcome" desc="For students who went for higher studies, started a venture, or were placed outside the cell. Placement through offers here is counted automatically.">
            <ActionForm action={saveOutcome} reset className="grid gap-3 md:grid-cols-4">
              <div><label className={labelCls} htmlFor="or">Roll number</label><input id="or" name="roll" required maxLength={40} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ok">Outcome</label><select id="ok" name="kind" className={inputCls}><option value="higher_studies">Higher studies</option><option value="placed">Placed outside the cell</option><option value="entrepreneur">Entrepreneur</option><option value="none">Not placed</option><option value="clear">Remove the outcome</option></select></div>
              <div><label className={labelCls} htmlFor="oe">Employer or venture</label><input id="oe" name="employer" maxLength={200} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="op">Package per year (Rs)</label><input id="op" name="package" inputMode="numeric" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="oi">Institution (higher studies)</label><input id="oi" name="institution" maxLength={200} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="oa">Programme admitted to</label><input id="oa" name="programme_admitted" maxLength={150} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="od">Detail</label><input id="od" name="detail" maxLength={1000} className={inputCls} /></div>
              <label className="flex items-end gap-2 pb-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="verified" /> Proof seen</label>
              <div><Submit className={btnPrimary}>Save</Submit></div>
            </ActionForm>
          </Section>
        )}
        {canWrite && (
          <Section title="Add an exam qualification" desc="NAAC 5.2.3: NET, SLET, GATE, GMAT, CAT, GRE, JAM, IELTS, TOEFL, civil services, state government and others.">
            <ActionForm action={addExam} reset className="grid gap-3 md:grid-cols-6">
              <div><label className={labelCls} htmlFor="xr">Roll number</label><input id="xr" name="roll" required maxLength={40} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="xe">Exam</label><select id="xe" name="exam" className={inputCls}>{EXAMS.map((e) => <option key={e} value={e}>{e}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="xo">If other, which</label><input id="xo" name="exam_other" maxLength={100} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="xy">Year</label><input required id="xy" name="year" defaultValue={year} inputMode="numeric" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="xg">Registration / roll no.</label><input id="xg" name="reg" maxLength={60} className={inputCls} /></div>
              <label className="flex items-end gap-2 pb-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="verified" /> Proof seen</label>
              <div><Submit className={btnPrimary}>Add</Submit></div>
            </ActionForm>
          </Section>
        )}
        <Section title={`Exam qualifications in ${year}`} flush right={<form className="flex items-center gap-2"><input type="hidden" name="tab" value="outcomes" /><label className="sr-only" htmlFor="qy">Year</label><input id="qy" name="year" defaultValue={year} className={`${inputBase} w-20`} /><button className={btnGhost}>Show</button></form>}>
          {exams.length ? <Table head={[{ label: "Student" }, { label: "Exam" }, { label: "Registration" }, { label: "Proof" }, { label: "Action" }]}>
            {exams.map((x) => <tr key={x.id}><td className={td}>{x.student?.full_name} <span className="text-cx-faint">{x.student?.roll_number}</span></td><td className={td}>{x.exam === "Other" ? x.exam_other ?? "Other" : x.exam}</td><td className={td}>{x.reg_number}</td>
              <td className={td}><Status tone={x.verified ? "ok" : "warn"}>{x.verified ? "seen" : "not seen"}</Status></td>
              <td className={td}>{canWrite && <ActionForm action={deleteExam}><input type="hidden" name="id" value={x.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}</td></tr>)}
          </Table> : <Empty>None recorded for {year}.</Empty>}
        </Section>
      </div>
    );
  } else if (tab === "settings") {
    body = (
      <Section title="Report settings" desc="How the placement % is worked out, and the column labels of the NIRF and NAAC tables (edit them when the formats change).">
        {isHead && !readOnly ? (
          <ActionForm action={saveReportConfig} className="space-y-4">
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="subtract_higher" defaultChecked={cfg.subtract_higher_studies} /> Leave students in higher studies out of the denominator (placed / (graduating - higher studies))</label>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="exclude_opted_out" defaultChecked={cfg.exclude_opted_out_report} /> Leave students who opted out of placements out of the denominator (used only when the active placement policy does not set it)</label>
            {cfg.opted_source === "policy" && <p className="text-[12.5px] text-cx-muted">The active placement policy{cfg.policy_name ? ` (${cfg.policy_name})` : ""} sets this now, so it decides: opted-out students are {cfg.exclude_opted_out ? "left out of" : "counted in"} the placement %. Change it on the Policy page.</p>}
            <div className="grid gap-3 md:grid-cols-2">
              {Object.keys(LABELS).map((k) => <div key={k}><label className={labelCls} htmlFor={`l_${k}`}>{LABELS[k]}</label><input id={`l_${k}`} name={`l_${k}`} defaultValue={label(cfg.labels, k)} maxLength={200} className={inputCls} /></div>)}
            </div>
            <Submit className={btnPrimary}>Save settings</Submit>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-text-2">Placement % = placed / (students{cfg.subtract_higher_studies ? " - higher studies" : ""}{cfg.exclude_opted_out ? " - opted out" : ""}).{optedNote} Only the TPO head changes this.</p>}
      </Section>
    );
  }

  return (
    <div className="max-w-[1200px]">
      <PageHeader title="Placement reports" sub="Placement %, salaries, companies, and supporting data for NIRF and NAAC. Coordinators see the students in their scope." />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Reports">
        {TABS.map(([k, t]) => <Link key={k} href={`/office/reports?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${tab === k ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{t}</Link>)}
      </nav>
      {body}
    </div>
  );
}
