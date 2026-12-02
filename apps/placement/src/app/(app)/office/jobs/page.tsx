import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { JOB_KIND, JOB_STATUS, ctcText, jobTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, inputCls, labelCls, btnGhost, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DriveJobForm } from "@/components/drive-job-form";
import { saveFlag, saveJob, setFlagStudents } from "./actions";

export const metadata = { title: "Jobs and internships" };
export const dynamic = "force-dynamic";

const PAGE = 50;
type Row = { id: number; title: string; kind: string; status: string; ctc_min: number | null; ctc_max: number | null; stipend: number | null;
  company_id: number; drive_id: number | null; created_at: string };

export default async function Jobs({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string; company?: string; drive?: string; page?: string }> }) {
  const c = await requireOffice();
  const sp = await searchParams;
  const status = sp.status && JOB_STATUS[sp.status] ? sp.status : null;
  const kind = sp.kind && JOB_KIND[sp.kind] ? sp.kind : null;
  const company = Number(sp.company) || null;
  const driveId = Number(sp.drive) || null;
  const page = Math.max(0, Number(sp.page) || 0);
  const L = loose(c.db);
  let q = L.from("job").select("id, title, kind, status, ctc_min, ctc_max, stipend, company_id, drive_id, created_at", { count: "exact" }).eq("org_id", c.org.id);
  if (status) q = q.eq("status", status);
  if (kind) q = q.eq("kind", kind);
  if (company) q = q.eq("company_id", company);
  const [jobs, cos, drives, flags] = await Promise.all([
    q.order("created_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1),
    L.from("company").select("id, name, status").eq("org_id", c.org.id).order("name").limit(1000),
    L.from("drive").select("id, title, company_id, starts_on, status").eq("org_id", c.org.id).in("status", ["planned", "registration_open", "in_progress"]).order("starts_on").limit(300),
    L.from("flag_def").select("key, label").eq("org_id", c.org.id).order("label"),
  ]);
  const companies = (cos.data ?? []) as { id: number; name: string; status: string }[];
  const name = new Map(companies.map((x) => [x.id, x.name]));
  const rows = (jobs.data ?? []) as Row[];
  const total = jobs.count ?? rows.length;
  const driveOpts = ((drives.data ?? []) as { id: number; title: string | null; company_id: number; starts_on: string | null }[])
    .map((d) => ({ id: d.id, company_id: d.company_id, label: `${d.title ?? name.get(d.company_id) ?? "Drive"}${d.starts_on ? ` (${d.starts_on})` : ""}` }));
  const qs = (p: number) => `?${new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(company ? { company: String(company) } : {}), page: String(p) })}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Jobs and internships" sub="Each job has its own eligibility rules. Students see open jobs they qualify for." />
      <Section title={`Jobs (${total})`} flush right={
        <form className="flex flex-wrap gap-2">
          <select name="status" defaultValue={status ?? ""} className={inputBase}><option value="">Any status</option>{Object.entries(JOB_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="kind" defaultValue={kind ?? ""} className={inputBase}><option value="">Any kind</option>{Object.entries(JOB_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="company" defaultValue={company ?? ""} className={inputBase + " max-w-48"}><option value="">Any company</option>{companies.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <button className={btnGhost}>Filter</button>
        </form>}>
        {rows.length ? (
          <Table head={[{ label: "Job" }, { label: "Company" }, { label: "Kind" }, { label: "Pay" }, { label: "Status" }]}>
            {rows.map((j) => (
              <tr key={j.id}>
                <td className={td}><Link href={`/office/jobs/${j.id}`} className={linkCls}>{j.title}</Link>{j.drive_id && <div className="text-[12.5px] text-cx-muted"><Link href={`/office/drives/${j.drive_id}`} className="hover:underline">In a drive</Link></div>}</td>
                <td className={td}><Link href={`/office/companies/${j.company_id}`} className="hover:underline">{name.get(j.company_id) ?? ""}</Link></td>
                <td className={td}>{JOB_KIND[j.kind]}</td>
                <td className={td}>{ctcText(j)}</td>
                <td className={td}><Status tone={jobTone(j.status)}>{JOB_STATUS[j.status]}</Status></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No jobs match.</Empty>}
        {total > PAGE && (
          <div className="flex justify-between px-5 py-3 text-[13px]">
            {page > 0 ? <Link href={qs(page - 1)} className={linkCls}>Previous</Link> : <span />}
            {(page + 1) * PAGE < total ? <Link href={qs(page + 1)} className={linkCls}>Next</Link> : <span />}
          </div>
        )}
      </Section>
      {c.isStaff && (
        <div id="add"><Section title="Add a job or internship" desc="It starts as a draft. Set eligibility, then open it.">
          <DriveJobForm action={saveJob} companies={companies.filter((x) => x.status !== "blacklisted")} drives={driveOpts} companyId={company} driveId={driveId} submit="Add job" />
        </Section></div>
      )}
      <Section title="Student flags" desc="Yes/no marks the office keeps for students (for example a signed placement undertaking). A job can require them.">
        <div className="space-y-4">
          {((flags.data ?? []) as { key: string; label: string }[]).length ? (
            <ul className="divide-y divide-cx-line text-[13.5px]">
              {((flags.data ?? []) as { key: string; label: string }[]).map((x) => (
                <li key={x.key} className="flex items-center justify-between py-2"><span>{x.label} <span className="text-cx-muted">({x.key})</span></span>
                  {c.isStaff && <ActionForm action={saveFlag}><input type="hidden" name="key" value={x.key} /><input type="hidden" name="label" value={x.label} /><input type="hidden" name="delete" value="1" /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</li>
              ))}
            </ul>
          ) : <p className="text-[13.5px] text-cx-muted">No flags yet.</p>}
          {c.isStaff && (
            <ActionForm action={saveFlag} reset className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1"><label className={labelCls}>New flag</label><input name="label" required maxLength={120} className={inputCls} placeholder="Signed placement undertaking" /></div>
              <Submit className={btnPrimary}>Add flag</Submit>
            </ActionForm>
          )}
          {(c.isStaff || c.isFaculty) && ((flags.data ?? []) as unknown[]).length > 0 && (
            <ActionForm action={setFlagStudents} className="grid gap-3 sm:grid-cols-4">
              <div><label className={labelCls}>Flag</label><select name="key" className={inputCls}>{((flags.data ?? []) as { key: string; label: string }[]).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></div>
              <div><label className={labelCls}>Set or clear</label><select name="on" className={inputCls}><option value="1">Set</option><option value="0">Clear</option></select></div>
              <div className="sm:col-span-2"><label className={labelCls}>Roll numbers (one per line or comma separated)</label><textarea name="rolls" rows={2} className={inputCls} /></div>
              <div className="sm:col-span-4"><Submit className={btnPrimary}>Apply to students</Submit></div>
            </ActionForm>
          )}
        </div>
      </Section>
    </div>
  );
}
