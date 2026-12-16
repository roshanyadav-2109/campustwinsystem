import { requireCounsellor } from "@/lib/context";
import { programmesOf, sourcesOf, counsellorsOf } from "@/lib/data";
import { PageHeader, Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { LeadFields } from "../lead-fields";
import { addLead } from "../actions";

export const metadata = { title: "New enquiry" };
export const dynamic = "force-dynamic";

// A walk-in or a phone call, typed by the office. The consent tick is the DPDP proof (recorded with who typed it).
export default async function NewLead() {
  const ctx = await requireCounsellor();
  const [programmes, sources, counsellors] = await Promise.all([programmesOf(ctx), sourcesOf(ctx), ctx.isHead ? counsellorsOf(ctx) : Promise.resolve([])]);
  return (
    <div className="max-w-[860px]">
      <PageHeader title="New enquiry" sub="A walk-in, a phone call or a message. A repeat phone or email is caught before it is saved." />
      <ActionForm action={addLead} className="space-y-4">
        <Section>
          <LeadFields programmes={programmes.filter((p) => p.is_open)} sources={sources} isNew />
        </Section>
        <Section>
          <div className="grid gap-3 sm:grid-cols-2">
            {ctx.isHead && (
              <div><label htmlFor="owner_id" className={labelCls}>Counsellor</label>
                <select id="owner_id" name="owner_id" defaultValue="" className={inputCls}>
                  <option value="">By the assignment rules</option>
                  {counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}
                </select></div>
            )}
            <div className="sm:col-span-2"><label htmlFor="note" className={labelCls}>What they asked</label>
              <textarea id="note" name="note" rows={3} maxLength={1000} className={inputCls} /></div>
          </div>
          <label className="mt-4 flex items-start gap-2 text-[13.5px] text-cx-text">
            <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 accent-cx-text" />
            <span>The person agreed that we may contact them about admissions by phone, SMS, WhatsApp and email.<span className="text-cx-bad" aria-hidden="true"> *</span></span>
          </label>
          <label className="mt-2 flex items-center gap-2 text-[12.5px] text-cx-muted">
            <input type="checkbox" name="force" value="1" className="h-4 w-4 accent-cx-text" /> Save as a separate enquiry even if the phone or email is already known (a sibling, for example)
          </label>
        </Section>
        <Submit className={btnPrimary} pending="Saving">Save enquiry</Submit>
      </ActionForm>
    </div>
  );
}
