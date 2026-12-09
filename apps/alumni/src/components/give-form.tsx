import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;
export type GiveCampaign = {
  id: number; slug?: string; suggested: number[]; min: number; tax80g: boolean; foreignOk: boolean;
  teams: { id: number; label: string }[]; instalmentId?: number | null; instalmentAmount?: number | null;
};

// The donation form, shared by the public campaign page and the signed-in Giving page. The amount is only what the donor
// chose; the database fixes everything else (receipt, 80G, FCRA).
export function GiveForm({ action, c, defaults, guest }: { action: Action; c: GiveCampaign; defaults?: { name?: string; email?: string }; guest?: boolean }) {
  const id = `g${c.id}`;
  return (
    <ActionForm action={action} className="space-y-3">
      <input type="hidden" name="campaign_id" value={c.id} />
      {c.slug && <input type="hidden" name="slug" value={c.slug} />}
      {c.instalmentId ? <input type="hidden" name="instalment_id" value={c.instalmentId} /> : null}
      <fieldset>
        <legend className={labelCls}>Amount (₹) <span className="text-cx-bad" aria-hidden="true">*</span></legend>
        {!c.instalmentAmount && c.suggested.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {c.suggested.map((a) => (
              <label key={a} className="cursor-pointer rounded-md border border-cx-line-strong bg-cx-card px-3 py-1.5 text-[13.5px] text-cx-text has-[:checked]:border-cx-text has-[:checked]:bg-cx-raised">
                <input type="radio" name="preset" value={a} className="sr-only" />₹{Number(a).toLocaleString("en-IN")}
              </label>
            ))}
          </div>
        )}
        <input name="amount" inputMode="decimal" defaultValue={c.instalmentAmount ?? ""} readOnly={!!c.instalmentAmount} placeholder={`Other amount, at least ${c.min}`} aria-label="Amount in rupees" className={`${inputCls} text-right tabular-nums`} />
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`${id}n`} className={labelCls}>Your name</label><input id={`${id}n`} name="name" required maxLength={150} defaultValue={defaults?.name ?? ""} autoComplete="name" className={inputCls} /></div>
        <div><label htmlFor={`${id}e`} className={labelCls}>Email{guest ? "" : " (optional)"}</label><input id={`${id}e`} name="email" type="email" required={!!guest} defaultValue={defaults?.email ?? ""} autoComplete="email" className={inputCls} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`${id}p`} className={labelCls}>Phone (optional)</label><input id={`${id}p`} name="phone" inputMode="tel" maxLength={20} autoComplete="tel" className={inputCls} /></div>
        <div>
          <label htmlFor={`${id}c`} className={labelCls}>I am</label>
          <select id={`${id}c`} name="donor_citizenship" defaultValue="indian" className={inputCls}>
            <option value="indian">An Indian resident</option><option value="nri">An NRI (Indian citizen abroad)</option>
            {c.foreignOk && <option value="foreign">A foreign citizen (including OCI)</option>}
          </select>
        </div>
      </div>
      {c.tax80g && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor={`${id}x`} className={labelCls}>PAN (needed for the 80G receipt)</label><input id={`${id}x`} name="donor_pan" maxLength={10} autoComplete="off" className={`${inputCls} uppercase`} /></div>
          <div><label htmlFor={`${id}a`} className={labelCls}>Address (printed on the receipt)</label><input id={`${id}a`} name="donor_address" maxLength={500} autoComplete="street-address" className={inputCls} /></div>
        </div>
      )}
      {c.teams.length > 0 && (
        <div>
          <label htmlFor={`${id}t`} className={labelCls}>Team (optional)</label>
          <select id={`${id}t`} name="team_id" defaultValue="" className={inputCls}><option value="">No team</option>{c.teams.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </div>
      )}
      <label className="flex items-start gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="consent_recognition" className="mt-1 h-4 w-4 accent-cx-text" /> You may name me on this campaign&apos;s donor wall</label>
      <label className="flex items-start gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="anonymous" className="mt-1 h-4 w-4 accent-cx-text" /> I want to give anonymously (the institution still keeps its records)</label>
      <Submit className={btnPrimary} pending="Opening payment">Continue to payment</Submit>
      <p className="text-[12px] leading-5 text-cx-faint">
        Your payment goes straight to the institution&apos;s account.{c.tax80g ? " You get an 80G receipt if the institution is registered and you give your PAN." : ""} {c.foreignOk ? "" : "Donations from foreign citizens cannot be accepted here."}
      </p>
    </ActionForm>
  );
}
