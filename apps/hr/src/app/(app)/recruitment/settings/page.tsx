import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { Section, PageHeader, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { purgeNow, saveRecruitSettings, seedRecruitDefaults } from "../actions";

export const metadata = { title: "Hiring settings" };

const DEFAULT_CONSENT = "I agree that this organisation may keep and use the details and resume I submit to consider me for jobs, and may contact me about them. I understand they are deleted after the retention period and that I can ask for them to be erased at any time.";

export default async function HiringSettings() {
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const [{ data: s }, { data: st }] = await Promise.all([
    db.from("recruit_settings").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("settings").select("sub_address").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const sub = st?.sub_address as string | null | undefined;
  return (
    <div className="max-w-[760px]">
      <PageHeader title="Hiring settings" sub="The careers page, how long candidate data is kept, and standard templates" />
      <div className="space-y-4">
        <Section title="Careers page" desc={sub ? `Your public page is /careers/${sub}` : "Set a sub-address in Settings, Branding to get a public careers page."}>
          <ActionForm action={saveRecruitSettings} className="space-y-3">
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="careers_enabled" defaultChecked={s?.careers_enabled ?? true} className="h-4 w-4 rounded border-cx-line-strong" /> The careers page is on</label>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="require_requisition" defaultChecked={s?.require_requisition ?? false} className="h-4 w-4 rounded border-cx-line-strong" /> An opening needs an approved requisition before it can go live</label>
            <div><label htmlFor="rs-intro" className={labelCls}>Introduction shown above the posts</label><textarea id="rs-intro" name="intro_text" rows={3} maxLength={1000} defaultValue={s?.intro_text ?? ""} className={inputCls} /></div>
            <div><label htmlFor="rs-consent" className={labelCls}>Consent wording on the application form</label><textarea id="rs-consent" name="consent_text" rows={4} maxLength={1500} required defaultValue={s?.consent_text ?? DEFAULT_CONSENT} className={inputCls} /></div>
            <div className="max-w-[260px]"><label htmlFor="rs-ret" className={labelCls}>Keep unsuccessful candidates for (months)</label>
              <input id="rs-ret" name="retention_months" type="number" min={1} max={120} required defaultValue={s?.retention_months ?? 12} className={inputCls} /></div>
            <Submit className={btnPrimary}>Save settings</Submit>
          </ActionForm>
        </Section>
        <Section title="Clean-up" desc="Rejected and withdrawn candidates, and candidates for posts closed longer than this, are deleted every night with their resumes. Hired candidates stay with the employee record.">
          <ActionForm action={purgeNow}><Submit className={btnGhost} pending="Cleaning up">Clean up now</Submit></ActionForm>
        </Section>
        <Section title="Standard templates" desc="Adds an offer letter, an appraisal letter, a new joiner checklist and two promotion file formats. You can edit all of them. Adding twice changes nothing.">
          <ActionForm action={seedRecruitDefaults}><Submit className={btnGhost} pending="Adding">Add the standard templates</Submit></ActionForm>
        </Section>
      </div>
    </div>
  );
}
