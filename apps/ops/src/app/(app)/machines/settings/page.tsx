import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MACHINE_TABS } from "@/lib/machines";
import { saveMachineSettings } from "../actions";

export const metadata = { title: "Machine settings" };
export const dynamic = "force-dynamic";

type Settings = { students_on: boolean; mark_day: boolean; match_by: string; repeat_minutes: number; tell_arrival: boolean; not_arrived_by: string | null;
  tell_not_arrived: boolean; silent_hours: number; higher_ed: boolean; late_after: string | null };

const check = "flex items-start gap-2 text-[13.5px] text-cx-text-2";

// The campus's rules for student punches. Off until the office switches it on.
export default async function MachineSettings() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const { data } = await loose(ctx.db).rpc("ops_machine_settings");
  const s = (data ?? {}) as Settings;
  const he = !!s.higher_ed;
  return (
    <div className="max-w-[860px]">
      <PageHeader title="Machine settings" sub="How student punches from this campus's machines are used." />
      <SectionTabs items={MACHINE_TABS} at="/machines/settings" qs="" />
      <ActionForm action={saveMachineSettings} className="space-y-4">
        <Section title="Student attendance from machines">
          <div className="space-y-3 px-5 pb-4">
            <label className={check}><input type="checkbox" name="students_on" value="1" defaultChecked={s.students_on} className="mt-1" />
              <span><b>Switch on for this campus.</b> Punches by students on the campus&apos;s machines are recorded and used as set below. While off, machines still send punches; they are kept but not used.</span></label>
            <label className={check}><input type="checkbox" name="mark_day" value="1" defaultChecked={s.mark_day} className="mt-1" />
              {he
                ? <span><b>Count campus entry as day attendance.</b> Off: entry punches only show who was on campus, and teachers keep marking lectures.</span>
                : <span><b>Mark the day present from the first punch in at an entry gate.</b> Late after {s.late_after ?? "the late time"} (set in CampusTwin attendance settings). Teachers can still correct a day with a reason.</span>}</label>
          </div>
        </Section>

        <Section title="Finding the student">
          <div className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="s-match">User ID on the machine is</label>
              <select id="s-match" name="match_by" required defaultValue={s.match_by ?? "admission"} className={inputCls}>
                <option value="admission">{he ? "Admission or registration number" : "Admission number"}</option>
                <option value="roll">Class roll number (only when no two students share it)</option>
                <option value="map_only">Only codes linked by the office</option>
              </select></div>
            <div><label className={labelCls} htmlFor="s-rep">Ignore a repeat punch within (minutes)</label>
              <input id="s-rep" name="repeat_minutes" type="number" min={1} max={120} required defaultValue={s.repeat_minutes ?? 5} className={inputCls} /></div>
            <p className="text-[12.5px] text-cx-muted sm:col-span-2">IDs that find no student, or more than one, wait under <Link className={linkCls} href="/machines/unmatched">Unmatched</Link>. Nothing is guessed.</p>
          </div>
        </Section>

        {!he && (
          <Section title="Messages to parents" desc="Sent the way set in CampusTwin notification settings (Arrived at school; Not arrived at school).">
            <div className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
              <label className={`${check} sm:col-span-2`}><input type="checkbox" name="tell_arrival" value="1" defaultChecked={s.tell_arrival} className="mt-1" /><span>Tell parents when their child arrives (&quot;Arrived at 08:02&quot;).</span></label>
              <label className={`${check} sm:col-span-2`}><input type="checkbox" name="tell_not_arrived" value="1" defaultChecked={s.tell_not_arrived} className="mt-1" /><span>Tell parents when their child has not arrived by this time. Not sent on Sundays and holidays, for hostel students or approved leave, or while an entry machine is silent.</span></label>
              <div><label className={labelCls} htmlFor="s-by">Not arrived by</label><input id="s-by" name="not_arrived_by" type="time" defaultValue={s.not_arrived_by ?? ""} className={inputCls} /></div>
            </div>
          </Section>
        )}

        <Section title="Silent machines">
          <div className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
            <div><label className={labelCls} htmlFor="s-sil">Tell the office when a machine sends nothing for (hours)</label>
              <input id="s-sil" name="silent_hours" type="number" min={0} max={72} required defaultValue={s.silent_hours ?? 3} className={inputCls} /></div>
            <p className="self-end text-[12.5px] text-cx-muted">A notice in the app (no SMS), once a day, Monday to Saturday 08:00 to 18:00, not on holidays. 0 = never.</p>
          </div>
        </Section>
        <Submit className={btnPrimary} pending="Saving">Save settings</Submit>
      </ActionForm>
    </div>
  );
}
