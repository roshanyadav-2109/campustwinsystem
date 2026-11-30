import { requireOwnerOrHead } from "@/lib/context";
import { STATES, fmtDate } from "@/lib/format";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSettings } from "../actions";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const { db, org } = await requireOwnerOrHead();
  const { data: s } = await db.from("settings").select("legal_name, gstin, state_code, books_locked_until").eq("org_id", org.id).single();

  return (
    <div>
      <div className="grid max-w-[760px] items-start gap-4">
        <Section title="Organisation and GST">
          <ActionForm action={saveSettings} className="space-y-4">
            <div><label htmlFor="legal_name" className={labelCls}>Legal name (on invoices)</label><input id="legal_name" name="legal_name" maxLength={200} defaultValue={s?.legal_name ?? ""} className={inputCls} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="state_code" className={labelCls}>State</label>
                <select id="state_code" name="state_code" defaultValue={s?.state_code ?? ""} required className={inputCls}>
                  <option value="" disabled>Choose</option>
                  {STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                </select>
              </div>
              <div><label htmlFor="gstin" className={labelCls}>GSTIN</label><input id="gstin" name="gstin" maxLength={15} defaultValue={s?.gstin ?? ""} className={`${inputCls} uppercase`} /></div>
            </div>
            <div>
              <label htmlFor="books_locked_until" className={labelCls}>Books locked up to</label>
              <input id="books_locked_until" name="books_locked_until" type="date" defaultValue={s?.books_locked_until ?? ""} className={inputCls} />
              <p className="mt-1 text-[12px] text-cx-faint">Nothing dated on or before this can be posted or cancelled. Set it after filing returns or closing a month.{s?.books_locked_until ? ` Now locked up to ${fmtDate(s.books_locked_until)}.` : ""}</p>
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>

      </div>
    </div>
  );
}
