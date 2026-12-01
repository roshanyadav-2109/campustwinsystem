import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { JOB_KIND, JOB_STATUS, WORK_MODE, ctcText, jobTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { postJob } from "../actions";

export const metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

type Job = { id: number; title: string; kind: string; status: string; drive_id: number | null; location: string | null; work_mode: string; ctc_min: number | null; ctc_max: number | null; stipend: number | null; openings: number | null };
type Drive = { id: number; title: string };

export default async function RecruiterJobs() {
  const c = await requireRecruiter();
  const L = loose(c.db);
  const [jobs, drives, home] = await Promise.all([L.rpc("r_jobs", { p_org: c.org.id }), L.rpc("r_drives", { p_org: c.org.id }), L.rpc("r_home", { p_org: c.org.id })]);
  const rows = (jobs.data ?? []) as Job[];
  const ds = (drives.data ?? []) as Drive[];
  const canPost = !!home.data?.can?.jobs;
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Jobs" sub="Your company's jobs at this institution. Jobs you post wait for the placement office's approval and eligibility rules." />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Job" }, { label: "Kind" }, { label: "Pay" }, { label: "Where" }, { label: "Openings", right: true }, { label: "Status" }]}>
            {rows.map((j) => (
              <tr key={j.id}><td className={td}>{j.title}</td><td className={td}>{JOB_KIND[j.kind] ?? j.kind}</td><td className={td}>{ctcText(j)}</td>
                <td className={td}>{[j.location, WORK_MODE[j.work_mode]].filter(Boolean).join(" · ")}</td><td className={td + " text-right"}>{j.openings ?? ""}</td>
                <td className={td}><Status tone={jobTone(j.status)}>{JOB_STATUS[j.status] ?? j.status}</Status></td></tr>
            ))}
          </Table>
        ) : <Empty>No jobs yet.</Empty>}
      </Section>
      {canPost && (
        <Section title="Post a job">
          <ActionForm action={postJob} reset className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2"><label htmlFor="jt" className={labelCls}>Title</label><input id="jt" name="title" required maxLength={200} className={inputCls} /></div>
            <div><label htmlFor="jk" className={labelCls}>Kind</label><select id="jk" name="kind" className={inputCls}><option value="job">Job</option><option value="internship">Internship</option></select></div>
            <div><label htmlFor="jd" className={labelCls}>Drive</label><select id="jd" name="drive" className={inputCls}><option value="">Not tied to a drive</option>{ds.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select></div>
            <div><label htmlFor="jl" className={labelCls}>Location</label><input id="jl" name="location" maxLength={200} className={inputCls} /></div>
            <div><label htmlFor="jw" className={labelCls}>Work mode</label><select id="jw" name="work_mode" className={inputCls}>{Object.entries(WORK_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label htmlFor="j1" className={labelCls}>CTC from (₹ a year)</label><input id="j1" name="ctc_min" inputMode="numeric" className={inputCls} /></div>
            <div><label htmlFor="j2" className={labelCls}>CTC up to (₹ a year)</label><input id="j2" name="ctc_max" inputMode="numeric" className={inputCls} /></div>
            <div><label htmlFor="j3" className={labelCls}>Stipend (₹ a month, internships)</label><input id="j3" name="stipend" inputMode="numeric" className={inputCls} /></div>
            <div><label htmlFor="j4" className={labelCls}>Bond (months)</label><input id="j4" name="bond_months" type="number" min={0} max={120} className={inputCls} /></div>
            <div><label htmlFor="j5" className={labelCls}>Joining date</label><input id="j5" name="joining_date" type="date" className={inputCls} /></div>
            <div><label htmlFor="j6" className={labelCls}>Openings</label><input id="j6" name="openings" type="number" min={1} className={inputCls} /></div>
            <div className="md:col-span-3"><label htmlFor="j7" className={labelCls}>Description</label><textarea id="j7" name="description" rows={5} maxLength={10000} className={inputCls} /></div>
            <div><Submit className={btnPrimary}>Send for approval</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
