import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";
import type { TdsSection } from "@/lib/tax";
import { PageHeader, Section, labelCls, inputCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deductOnPayment, tdsPreview } from "@/app/(app)/tax-actions";

export const metadata = { title: "Deduct on a payment" };

export default async function Page() {
  const { db, org, canWrite } = await requireBooks();
  const [{ data: parties }, { data: sections }] = await Promise.all([
    db.from("party").select("id, name").eq("org_id", org.id).eq("active", true).in("kind", ["vendor", "both"]).order("name"),
    loose(db).rpc("tds_sections", { p_date: null }),
  ]);
  return (
    <div>
      <PageHeader title="Deduct on a payment" sub="For an advance or a payment that is not against a bill. Tax on a bill is deducted when you post the bill." />
      {!canWrite ? <Section><p className="text-[13.5px] text-cx-text-2">You have view-only access.</p></Section> : (
        <Section>
          <ActionForm action={deductOnPayment} className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="party_id" className={labelCls}>Paid to</label><select id="party_id" name="party_id" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{(parties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div><label htmlFor="section" className={labelCls}>Nature of payment</label><select id="section" name="section" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{((sections ?? []) as TdsSection[]).map((s) => <option key={s.section_code} value={s.section_code}>{s.old_section ? `${s.old_section} · ` : ""}{s.name.slice(0, 80)} ({s.rate}%)</option>)}</select></div>
            <div><label htmlFor="date" className={labelCls}>Date of payment</label><input id="date" name="date" type="date" required defaultValue={todayIST()} className={inputCls} /></div>
            <div><label htmlFor="gross" className={labelCls}>Amount paid, before tax (₹)</label><input id="gross" name="gross" inputMode="decimal" required className={`${inputCls} tabular-nums`} /></div>
            <div className="sm:col-span-2"><label htmlFor="note" className={labelCls}>Note</label><input id="note" name="note" maxLength={200} className={inputCls} /></div>
            <div className="flex gap-2 sm:col-span-2"><Submit className={btnPrimary}>Deduct</Submit></div>
          </ActionForm>
          <div className="mt-6 border-t border-cx-line pt-4">
            <p className="mb-2 text-[13px] font-medium text-cx-text-2">Check what would be deducted</p>
            <ActionForm action={tdsPreview} className="grid gap-3 sm:grid-cols-5">
              <select name="party_id" aria-label="Paid to" required defaultValue="" className={inputCls}><option value="" disabled>Paid to</option>{(parties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <select name="section" aria-label="Nature of payment" required defaultValue="" className={inputCls}><option value="" disabled>Nature</option>{((sections ?? []) as TdsSection[]).map((s) => <option key={s.section_code} value={s.section_code}>{s.old_section ?? s.section_code}</option>)}</select>
              <input name="date" type="date" aria-label="Date" defaultValue={todayIST()} className={inputCls} />
              <input name="base" aria-label="Amount" placeholder="Amount" inputMode="decimal" className={`${inputCls} tabular-nums`} />
              <Submit className={btnGhost}>Check</Submit>
            </ActionForm>
            <p className="mt-2 text-[12.5px] text-cx-muted">The answer appears as a notice at the bottom of the page.</p>
          </div>
        </Section>
      )}
    </div>
  );
}
