import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveOfferSettings } from "../../offers/actions";

export const metadata = { title: "Offer settings" };
export const dynamic = "force-dynamic";

type S = { offer_days: number; admit_days: number; auto_waitlist: boolean; offer_needs_approval: boolean; letter_signatory: string | null; letter_terms: string | null };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

export default async function OfferSettings() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("settings").select("offer_days, admit_days, auto_waitlist, offer_needs_approval, letter_signatory, letter_terms").eq("org_id", ctx.org.id).maybeSingle();
  const s = (data ?? { offer_days: 7, admit_days: 15, auto_waitlist: true, offer_needs_approval: false, letter_signatory: null, letter_terms: null }) as S;
  return (
    <ActionForm action={saveOfferSettings} className="max-w-[1100px] space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Offers">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="offer_days" className={labelCls}>Days to accept<Req /></label><input id="offer_days" name="offer_days" type="number" required min={1} max={60} defaultValue={s.offer_days} className={inputCls} /></div>
              <div><label htmlFor="admit_days" className={labelCls}>Days to finish admission<Req /></label><input id="admit_days" name="admit_days" type="number" required min={1} max={120} defaultValue={s.admit_days} className={inputCls} /></div>
            </div>
            <label className="flex items-start gap-2 border-t border-cx-line pt-4 text-[13.5px] text-cx-text"><input type="checkbox" name="auto_waitlist" defaultChecked={s.auto_waitlist} className="mt-0.5 h-4 w-4 shrink-0 accent-[#1f74dd]" /> Give a seat that is given up to the next person on the waiting list</label>
            <label className="flex items-start gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="offer_needs_approval" defaultChecked={s.offer_needs_approval} className="mt-0.5 h-4 w-4 shrink-0 accent-[#1f74dd]" /> A second admissions head approves every offer before the applicant sees it</label>
          </div>
        </Section>
        <Section title="Offer letter">
          <div className="space-y-4">
            <div><label htmlFor="letter_signatory" className={labelCls}>Who signs it</label><input id="letter_signatory" name="letter_signatory" maxLength={120} defaultValue={s.letter_signatory ?? ""} placeholder="Admissions Head" className={inputCls} /></div>
            <div><label htmlFor="letter_terms" className={labelCls}>Terms</label><textarea id="letter_terms" name="letter_terms" rows={7} maxLength={3000} defaultValue={s.letter_terms ?? ""} className={inputCls} /></div>
          </div>
        </Section>
      </div>
      <Submit className={btnPrimary} pending="Saving">Save</Submit>
    </ActionForm>
  );
}
