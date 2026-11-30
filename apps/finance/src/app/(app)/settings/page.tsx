import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STATES, fmtDate } from "@/lib/format";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSettings, supportAccess } from "../actions";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const { db, org, isOwner } = await requireOwnerOrHead();
  const { data: s } = await db.from("settings").select("legal_name, gstin, state_code, books_locked_until").eq("org_id", org.id).single();
  const { data: grant } = await loose(db).from("support_grant").select("until, reason").eq("org_id", org.id).gt("until", new Date().toISOString()).maybeSingle();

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
              <p className="mt-1 text-[12px] text-cx-faint">Moving the date earlier opens books that were closed, so it needs a reason and a second person to approve.</p>
              <input name="lock_reason" maxLength={200} placeholder="Reason (needed only when moving the date earlier)" className={`${inputCls} mt-2`} />
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>

        {isOwner && (
          <Section title="Support access" desc="Eternity staff can see your books to help you, but cannot change anything unless you allow it here, for a few days at a time. Every change they make is in the audit trail.">
            <ActionForm action={supportAccess} className="space-y-3">
              {grant ? <p className="text-[13.5px] text-cx-text">Support can change your books until {fmtDate(String(grant.until).slice(0, 10))}: {String(grant.reason)}.</p> : <p className="text-[13.5px] text-cx-muted">Support access is off.</p>}
              <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                <div><label htmlFor="days" className={labelCls}>Days (0 = off)</label><input id="days" name="days" type="number" min={0} max={14} defaultValue={0} className={inputCls} /></div>
                <div><label htmlFor="reason" className={labelCls}>What is the help for</label><input id="reason" name="reason" maxLength={300} className={inputCls} /></div>
              </div>
              <Submit className={btnPrimary}>Save</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
