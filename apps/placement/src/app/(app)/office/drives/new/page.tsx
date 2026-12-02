import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { redirect } from "next/navigation";
import { DRIVE_KIND, JOB_KIND, PUBLIC_MODE, ROUND_KIND, WORK_MODE } from "@/lib/drive";
import { PageHeader, Section, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setupDrive } from "../actions";

export const metadata = { title: "Set up a drive" };
export const dynamic = "force-dynamic";

const ROUNDS = 4;

// The whole drive on one page: drive, its first job, the job's eligibility and the rounds, saved together (plc.drive_setup; if any
// part is refused nothing is saved and what was typed stays). The separate pages stay for changes later and for more jobs.
export default async function NewDrive({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  const c = await requireOffice();
  if (!c.isStaff) redirect("/office/drives");
  const company = Number((await searchParams).company) || null;
  const L = loose(c.db);
  const [cos, flags] = await Promise.all([
    L.from("company").select("id, name, status").eq("org_id", c.org.id).neq("status", "blacklisted").order("name").limit(1000),
    L.from("flag_def").select("key, label").eq("org_id", c.org.id).order("label"),
  ]);
  const companies = (cos.data ?? []) as { id: number; name: string }[];
  const fl = (flags.data ?? []) as { key: string; label: string }[];
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Set up a drive" sub="Drive, job, eligibility and rounds on one page, saved together. Everything can be changed later on the drive and job pages.">
        <Link href="/office/drives" className={btnGhost}>All drives</Link>
      </PageHeader>
      {!companies.length ? (
        <Section><p className="text-[13.5px] text-cx-text-2">Add the company first on <Link href="/office/companies" className="font-medium text-cx-link hover:underline">Companies</Link>.</p></Section>
      ) : (
        <ActionForm action={setupDrive} className="space-y-4">
          <Section title="1. Drive">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><label className={labelCls}>Company</label>
                <select name="company" required defaultValue={company ?? ""} className={inputCls}><option value="" disabled>Choose</option>{companies.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div className="sm:col-span-2"><label className={labelCls}>Title (optional)</label><input name="title" maxLength={200} className={inputCls} placeholder="Campus drive 2026" /></div>
              <div><label className={labelCls}>Kind</label><select name="kind" defaultValue="on_campus" className={inputCls}>{Object.entries(DRIVE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label className={labelCls}>From</label><input name="starts_on" type="date" className={inputCls} /></div>
              <div><label className={labelCls}>To</label><input name="ends_on" type="date" className={inputCls} /></div>
              <div><label className={labelCls}>Registration closes (India time)</label><input name="registration_deadline" type="datetime-local" className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Venue</label><input name="venue" maxLength={200} className={inputCls} placeholder="Main auditorium" /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Public page</label><select name="public_mode" defaultValue="off" className={inputCls}>{Object.entries(PUBLIC_MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div className="sm:col-span-4"><label className={labelCls}>Instructions for students</label><textarea name="instructions" rows={2} maxLength={5000} className={inputCls} /></div>
            </div>
          </Section>
          <Section title="2. Job" desc="The first job of this drive. It starts as a draft; open it from the job page when ready. Leave the title empty to add jobs later.">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><label className={labelCls}>Job title</label><input name="job_title" maxLength={200} className={inputCls} placeholder="Software engineer" /></div>
              <div><label className={labelCls}>Kind</label><select name="job_kind" defaultValue="job" className={inputCls}>{Object.entries(JOB_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label className={labelCls}>Openings</label><input name="openings" type="number" min={1} className={inputCls} /></div>
              <div><label className={labelCls}>CTC from (rupees a year)</label><input name="ctc_min" type="number" min={0} step="1" className={inputCls} /></div>
              <div><label className={labelCls}>CTC up to (rupees a year)</label><input name="ctc_max" type="number" min={0} step="1" className={inputCls} /></div>
              <div><label className={labelCls}>Stipend (rupees a month)</label><input name="stipend" type="number" min={0} step="1" className={inputCls} /></div>
              <div><label className={labelCls}>Location</label><input name="location" maxLength={200} className={inputCls} /></div>
              <div><label className={labelCls}>Work mode</label><select name="work_mode" defaultValue="onsite" className={inputCls}>{Object.entries(WORK_MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div className="sm:col-span-4"><label className={labelCls}>Description</label><textarea name="description" rows={3} maxLength={10000} className={inputCls} /></div>
            </div>
          </Section>
          <Section title="3. Who can apply" desc="Leave empty for everyone. The job page has every rule and a preview of who qualifies.">
            <div className="grid gap-3 sm:grid-cols-4">
              <div><label className={labelCls}>Minimum CGPA (0 to 10)</label><input name="min_cgpa" type="number" step="0.01" min={0} max={10} className={inputCls} /></div>
              <div><label className={labelCls}>Most active backlogs</label><input name="max_active_backlogs" type="number" min={0} max={99} className={inputCls} /></div>
              <div><label className={labelCls}>Minimum 10th %</label><input name="min_tenth" type="number" step="0.01" min={0} max={100} className={inputCls} /></div>
              <div><label className={labelCls}>Minimum 12th %</label><input name="min_twelfth" type="number" step="0.01" min={0} max={100} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Programmes (comma separated)</label><input name="programmes" className={inputCls} placeholder="B.Tech, M.Tech" /></div>
              <div><label className={labelCls}>Branches</label><input name="branches" className={inputCls} placeholder="CSE, ECE" /></div>
              <div><label className={labelCls}>Batches (passing year)</label><input name="batch_years" className={inputCls} placeholder="2026" /></div>
              {fl.length > 0 && (
                <div className="sm:col-span-4"><span className={labelCls}>Students must have these flags</span>
                  <div className="flex flex-wrap gap-3 text-[13px]">{fl.map((x) => <label key={x.key} className="flex items-center gap-1.5"><input type="checkbox" name="flags" value={x.key} /> {x.label}</label>)}</div></div>
              )}
              <label className="flex items-center gap-2 text-[13px] sm:col-span-4"><input type="checkbox" name="apply_policy" defaultChecked /> Apply the placement policy (placed students only when the policy allows)</label>
            </div>
          </Section>
          <Section title="4. Rounds" desc="In order. Leave a row empty to skip it. Online rounds get their link (Meet, Teams or your own) on the drive page.">
            <div className="space-y-3">
              {Array.from({ length: ROUNDS }, (_, i) => (
                <div key={i} className="grid gap-3 border-b border-cx-line pb-3 last:border-0 sm:grid-cols-6">
                  <div className="sm:col-span-2"><label className={labelCls}>Round {i + 1}</label><input name={`r${i}_name`} maxLength={120} className={inputCls} placeholder={["Aptitude test", "Technical interview", "HR interview", ""][i]} /></div>
                  <div><label className={labelCls}>Kind</label><select name={`r${i}_kind`} defaultValue={["aptitude", "technical", "hr", "other"][i]} className={inputCls}>{Object.entries(ROUND_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                  <div><label className={labelCls}>Mode</label><select name={`r${i}_mode`} defaultValue="in_person" className={inputCls}><option value="in_person">In person</option><option value="online">Online</option></select></div>
                  <div><label className={labelCls}>Starts (India time)</label><input name={`r${i}_starts_at`} type="datetime-local" className={inputCls} /></div>
                  <div><label className={labelCls}>Venue</label><input name={`r${i}_venue`} maxLength={200} className={inputCls} /></div>
                </div>
              ))}
              <p className="text-[12.5px] text-cx-muted">Students who do not clear a round are out. To keep them in for a round, change it on the drive page.</p>
            </div>
          </Section>
          <div className="sticky bottom-0 z-10 -mx-1 flex gap-2 border-t border-cx-line bg-cx-bg px-1 py-3">
            <Submit className={btnPrimary + " h-10 px-4"} pending="Saving">Save the drive</Submit>
            <Link href="/office/drives" className={btnGhost + " h-10"}>Cancel</Link>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
