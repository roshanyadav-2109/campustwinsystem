import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { APP_STATUS, JOB_KIND, JOB_STATUS, RESULT_LABEL, WORK_MODE, appTone, ctcText, istShort, jobTone } from "@/lib/drive";
import { describeRules, type Rules } from "@/lib/eligibility";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, inputCls, labelCls, btnGhost, btnPrimary, btnDanger, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DriveJobForm, type JobRow } from "@/components/drive-job-form";
import { DriveEligibility } from "@/components/drive-eligibility";
import { RoundSheet } from "@/components/round-sheet";
import { SelectAll } from "@/components/bulk";
import { todayIST } from "@/lib/format";
import { deleteJob, officeRegister, previewRules, remindEligible, saveJob, saveRules, setAppStatus, setJobStatus, setOverride, shortlistSheet } from "../actions";

export const metadata = { title: "Job" };
export const dynamic = "force-dynamic";

const PAGE = 200;
type App = { id: number; student_id: number; full_name: string; roll_number: string; programme: string | null; branch: string | null; batch_year: number | null;
  cgpa: number | null; status: string; status_reason: string | null; applied_at: string; source: string; last_round: string | null; last_result: string | null; total: number };
type Ov = { id: number; student_id: number; kind: string; reason: string; at: string };
type Referral = { id: number; alumnus: { name?: string; batch_year?: number; company?: string } | null; note: string | null; status: string; student_id: number | null; at: string };

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; page?: string }> }) {
  const c = await requireOffice();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  const st = sp.status && APP_STATUS[sp.status] ? sp.status : null;
  const page = Math.max(0, Number(sp.page) || 0);
  const L = loose(c.db);
  // referral_note is not readable from the table (review L7, students read jobs): plc.job_office_extra
  const { data: j0 } = await L.from("job").select("id, org_id, company_id, drive_id, kind, title, location, work_mode, ctc_min, ctc_max, stipend, bond_months, joining_date, openings, description, status, created_by, approved_by, approved_at, created_at, updated_at").eq("id", id).eq("org_id", c.org.id).maybeSingle();
  if (!j0) notFound();
  const [{ data: extra }, { data: refData }] = await Promise.all([L.rpc("job_office_extra", { p_job: id }), L.rpc("job_referrals", { p_org: c.org.id, p_job: id })]);
  const j = { ...j0, referral_note: (extra as { referral_note?: string | null } | null)?.referral_note ?? null };
  const referrals = ((refData ?? []) as Referral[]);
  const [co, el, flags, drives, apps, ovs] = await Promise.all([
    L.from("company").select("id, name, status").eq("id", j.company_id).maybeSingle(),
    L.from("eligibility").select("rules").eq("job_id", id).maybeSingle(),
    L.from("flag_def").select("key, label").eq("org_id", c.org.id).order("label"),
    L.from("drive").select("id, title, company_id, starts_on").eq("company_id", j.company_id).in("status", ["planned", "registration_open", "in_progress"]).order("starts_on"),
    L.rpc("job_applications", { p_job: id, p_status: st, p_limit: PAGE, p_offset: page * PAGE }),
    c.isStaff ? L.from("eligibility_override").select("id, student_id, kind, reason, at").eq("job_id", id).order("at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const rules = (el.data?.rules ?? {}) as Rules;
  const rows = (apps.data ?? []) as App[];
  const total = rows[0]?.total ?? 0;
  const overrides = (ovs.data ?? []) as Ov[];
  let ovNames = new Map<number, string>();
  if (overrides.length) {
    const { data: s } = await L.from("student").select("id, roll_number, full_name").in("id", overrides.map((o) => o.student_id));
    ovNames = new Map(((s ?? []) as { id: number; roll_number: string; full_name: string }[]).map((x) => [x.id, `${x.roll_number} ${x.full_name}`]));
  }
  const can = c.isStaff;
  // who could apply and has not (1102): only for someone who may act for this company, and only while the job takes applications
  const { data: wait } = can && j.status === "open" ? await L.rpc("job_waiting", { p_org: c.org.id, p_job: id }) : { data: null };
  const w = wait as { open: boolean; eligible: number; applied: number; waiting: number; no_login: number; last_at: string | null } | null;
  const reminded = !!w?.last_at && new Date().getTime() - Date.parse(w.last_at) < 24 * 3600e3;
  const coName = co.data?.name ?? "";
  const driveOpts = ((drives.data ?? []) as { id: number; title: string | null; company_id: number; starts_on: string | null }[])
    .map((d) => ({ id: d.id, company_id: d.company_id, label: `${d.title ?? coName}${d.starts_on ? ` (${d.starts_on})` : ""}` }));
  const next: [string, string][] = j.status === "open" ? [["closed", "Close applications"], ["draft", "Move back to draft"]]
    : j.status === "closed" ? [["open", "Reopen"]] : [["open", j.status === "pending" ? "Approve and open" : "Open for applications"]];
  return (
    <div className="space-y-4">
      <PageHeader title={j.title} sub={<><Link href={`/office/companies/${j.company_id}`} className="hover:underline">{coName}</Link> · {JOB_KIND[j.kind]} · {ctcText(j)} · <Status tone={jobTone(j.status)}>{JOB_STATUS[j.status]}</Status></>}>
        <Link href="/office/jobs" className={btnGhost}>All jobs</Link>
        {j.drive_id && <Link href={`/office/drives/${j.drive_id}`} className={btnGhost}>Drive</Link>}
        {can && next.map(([s, label]) => (
          <ActionForm key={s} action={setJobStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={s} /><Submit className={s === "open" ? btnPrimary : btnGhost}>{label}</Submit></ActionForm>
        ))}
      </PageHeader>
      {j.status === "pending" && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">From a recruiter. Check it, then approve.</p>}

      <Section title="Eligibility" desc={describeRules(rules).join(" · ")}>
        <DriveEligibility jobId={id} rules={rules} flags={(flags.data ?? []) as { key: string; label: string }[]} canEdit={can} save={saveRules} preview={previewRules} />
      </Section>

      {(c.isHead || overrides.length > 0) && (
        <Section title="Exceptions for single students" phoneHideDesc desc="Only the TPO head can let a student in or keep one out, with a reason. Changes are audited.">
          {overrides.length > 0 && (
            <ul className="mb-3 divide-y divide-cx-line text-[13.5px]">
              {overrides.map((o) => <li key={o.id} className="py-1.5">{ovNames.get(o.student_id) ?? o.student_id}: <b>{o.kind === "allow" ? "let in" : "kept out"}</b> · {o.reason} <span className="text-cx-muted">({fmtDate(o.at.slice(0, 10))})</span></li>)}
            </ul>
          )}
          {c.isHead && (
            <ActionForm action={setOverride} reset className="grid gap-3 sm:grid-cols-4">
              <input type="hidden" name="id" value={id} />
              <div><label className={labelCls}>Roll number</label><input name="roll" required maxLength={40} className={inputCls} /></div>
              <div><label className={labelCls}>Exception</label><select name="kind" className={inputCls}><option value="allow">Let in</option><option value="block">Keep out</option><option value="clear">Remove the exception</option></select></div>
              <div className="sm:col-span-2"><label className={labelCls}>Reason</label><input name="reason" maxLength={500} className={inputCls} /></div>
              <div className="sm:col-span-4"><Submit className={btnPrimary}>Save exception</Submit></div>
            </ActionForm>
          )}
        </Section>
      )}

      {w?.open && (
        <Section title="Not applied yet">
          <div className={kpiStrip}>
            <Kpi label="Eligible" value={w.eligible} /><Kpi label="Applied" value={w.applied} /><Kpi label="Not applied" value={w.waiting} />
            {w.no_login > 0 && <Kpi label="Never signed in" value={w.no_login} />}
          </div>
          {reminded ? <p className="text-[13px] text-cx-muted">Reminded {istShort(w.last_at!)}</p> : w.waiting > 0 && (
            <ActionForm action={remindEligible}><input type="hidden" name="id" value={id} /><Submit className={btnGhost} pending="Sending">Send a reminder</Submit></ActionForm>
          )}
        </Section>
      )}

      <Section title={`Applications (${total})`} flush right={
        <form className="flex gap-2"><select name="status" defaultValue={st ?? ""} className={inputBase}><option value="">Every status</option>{Object.entries(APP_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><button className={btnGhost}>Show</button></form>}>
        {rows.length ? (
          <ActionForm action={setAppStatus}>
            <input type="hidden" name="job" value={id} />
            <Table head={[{ label: can ? <SelectAll name="app" /> : "" }, { label: "Student" }, { label: "Programme" }, { label: "CGPA", right: true }, { label: "Last round" }, { label: "Status" }]}>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className={td}>{can && <input type="checkbox" name="app" value={a.id} aria-label={`Select ${a.full_name}`} />}</td>
                  <td className={td}>{a.roll_number} {a.full_name}<div className="text-[12px] text-cx-muted">{a.source === "office" ? "Registered by the office" : `Applied ${fmtDate(a.applied_at.slice(0, 10))}`}</div></td>
                  <td className={td}>{[a.programme, a.branch, a.batch_year].filter(Boolean).join(" ")}</td>
                  <td className={td + " text-right"}>{a.cgpa ?? ""}</td>
                  <td className={td}>{a.last_round ? `${a.last_round}: ${RESULT_LABEL[a.last_result ?? ""] ?? ""}` : ""}</td>
                  <td className={td}><Status tone={appTone(a.status)}>{APP_STATUS[a.status]}</Status>{a.status_reason && <div className="text-[12px] text-cx-muted">{a.status_reason}</div>}
                    {can && (a.status === "shortlisted" || a.status === "registered") && <div><Link href={`/office/offers?application=${a.id}`} className="text-[12.5px] text-cx-link hover:underline">Record offer</Link></div>}</td>
                </tr>
              ))}
            </Table>
            {can && (
              <div className="flex flex-wrap items-end gap-3 border-t border-cx-line px-5 py-3">
                <div><label className={labelCls}>Set ticked to</label><select name="status" className={inputBase}><option value="shortlisted">Shortlisted</option><option value="rejected">Not selected</option><option value="no_show">Did not attend</option><option value="registered">Back to registered</option><option value="withdrawn">Withdrawn</option><option value="offered">Offer made (records an offer each)</option></select></div>
                <div className="min-w-[200px] flex-1"><label className={labelCls}>Reason (needed for not selected, withdrawn, did not attend)</label><input name="reason" maxLength={300} className={inputCls} /></div>
                <div><label className={labelCls}>{j.kind === "internship" ? "Offer: stipend a month" : "Offer: CTC a year"}</label><input name="ctc" inputMode="numeric" defaultValue={String((j.kind === "internship" ? j.stipend : j.ctc_max ?? j.ctc_min) ?? "")} className={inputBase + " w-32"} /></div>
                <div><label className={labelCls}>Offer: accept by</label><input name="accept_by" type="date" min={todayIST()} className={inputBase} /></div>
                <Submit className={btnPrimary}>Apply</Submit>
              </div>
            )}
          </ActionForm>
        ) : <Empty>No applications{st ? " with this status" : " yet"}.</Empty>}
        {total > PAGE && (
          <div className="flex justify-between px-5 py-3 text-[13px]">
            {page > 0 ? <Link href={`?${new URLSearchParams({ ...(st ? { status: st } : {}), page: String(page - 1) })}`} className={linkCls}>Previous</Link> : <span />}
            {(page + 1) * PAGE < total ? <Link href={`?${new URLSearchParams({ ...(st ? { status: st } : {}), page: String(page + 1) })}`} className={linkCls}>Next</Link> : <span />}
          </div>
        )}
      </Section>

      {can && (
        <Section title="Shortlist from a sheet" phoneHideDesc desc="Matched by roll number or email.">
          <RoundSheet action={shortlistSheet} hidden={{ job: id }} statusChoice={{ name: "status", options: [["shortlisted", "Shortlisted"], ["rejected", "Not selected"]] }}
            help="One roll number or email per row." placeholder={"roll\n21CS001\n21CS002"} />
        </Section>
      )}
      {can && (
        <Section title="Register students on their behalf" phoneHideDesc desc="For late or offline registrations. Only eligible students are added.">
          <ActionForm action={officeRegister} reset className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="id" value={id} />
            <div className="sm:col-span-2"><label className={labelCls}>Roll numbers</label><textarea name="rolls" required rows={2} className={inputCls} /></div>
            <div><label className={labelCls}>Reason</label><input name="reason" required maxLength={300} className={inputCls} placeholder="Registered at the desk" /></div>
            <div className="sm:col-span-3"><Submit className={btnPrimary}>Register</Submit></div>
          </ActionForm>
        </Section>
      )}

      <Section title="Alumni referrals" flush>
        {referrals.length ? (
          <Table head={[{ label: "Alumnus" }, { label: "Note" }, { label: "Student" }, { label: "Received" }]}>
            {referrals.map((r) => (
              <tr key={r.id}><td className={td}>{r.alumnus?.name ?? "Alumnus"}{r.alumnus?.batch_year ? ` (${r.alumnus.batch_year})` : ""}{r.alumnus?.company ? <div className="text-[12.5px] text-cx-muted">{r.alumnus.company}</div> : null}</td>
                <td className={td}>{r.note ?? ""}</td>
                <td className={td}>{r.student_id ? <Link href={`/office/students/${r.student_id}`} className={linkCls}>View student</Link> : ""}</td>
                <td className={td}>{fmtDate(r.at.slice(0, 10))}</td></tr>
            ))}
          </Table>
        ) : <Empty>No referrals for this job.</Empty>}
      </Section>

      {can ? (
        <Section title="Job details">
          <DriveJobForm action={saveJob} j={j as JobRow} drives={driveOpts} submit="Save" />
          {total === 0 && (
            <ActionForm action={deleteJob} className="mt-4 border-t border-cx-line pt-4"><input type="hidden" name="id" value={id} /><Submit className={btnDanger} pending="Deleting">Delete this job</Submit></ActionForm>
          )}
        </Section>
      ) : (
        <Section title="Job details">
          <dl className="grid gap-2 text-[13.5px] sm:grid-cols-3">
            <div><dt className="text-cx-muted">Location</dt><dd>{j.location ?? ""} · {WORK_MODE[j.work_mode]}</dd></div>
            <div><dt className="text-cx-muted">Joining</dt><dd>{j.joining_date ? fmtDate(j.joining_date) : ""}</dd></div>
            <div><dt className="text-cx-muted">Bond</dt><dd>{j.bond_months ? `${j.bond_months} months` : "None"}</dd></div>
            <div className="sm:col-span-3"><dt className="text-cx-muted">Description</dt><dd className="whitespace-pre-wrap">{j.description}</dd></div>
          </dl>
        </Section>
      )}
    </div>
  );
}
