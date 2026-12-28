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
    <div className="max-w-[1140px]">
      <PageHeader title="New enquiry" back={{ href: "/leads", label: "All enquiries" }} />
      <ActionForm action={addLead} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <LeadFields programmes={programmes.filter((p) => p.is_open)} sources={sources} isNew boxed />
        </div>
        <Section className="lg:sticky lg:top-4">
          <div className="space-y-4">
            {ctx.isHead && (
              <div><label htmlFor="owner_id" className={labelCls}>Counsellor</label>
                <select id="owner_id" name="owner_id" defaultValue="" className={inputCls}>
                  <option value="">By the assignment rules</option>
                  {counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}
                </select></div>
            )}
            <div><label htmlFor="note" className={labelCls}>What they asked</label>
              <textarea id="note" name="note" rows={4} maxLength={1000} className={inputCls} /></div>
            <label className="flex items-start gap-2.5 rounded-md bg-[#f1f7ff] p-3 text-[13px] text-cx-text">
              <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 shrink-0 accent-[#1f74dd]" />
              <span>They agreed that we may contact them about admissions by phone, SMS, WhatsApp and email.<span className="text-cx-bad" aria-hidden="true"> *</span></span>
            </label>
            <label className="flex items-start gap-2.5 px-3 text-[12.5px] text-cx-text-2">
              <input type="checkbox" name="force" value="1" className="mt-0.5 h-4 w-4 shrink-0 accent-[#1f74dd]" /> Save even if the mobile or email is already known (a sibling)
            </label>
            <Submit className={btnPrimary + " w-full"} pending="Saving">Save enquiry</Submit>
          </div>
        </Section>
      </ActionForm>
    </div>
  );
}
