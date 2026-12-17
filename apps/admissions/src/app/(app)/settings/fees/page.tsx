import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveFeeSettings } from "./actions";

export const metadata = { title: "Fee settings" };
export const dynamic = "force-dynamic";

type Choice = { org_id: string; name: string; gateway: string | null; chosen: boolean };

export default async function FeeSettings() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data: choices }, { data: st }] = await Promise.all([
    db.rpc("fin_choices", { p_org: ctx.org.id }),
    db.from("settings").select("offline_pay_note").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const list = (choices ?? []) as Choice[];
  const chosen = list.find((c) => c.chosen);
  const note = String((st as { offline_pay_note?: string | null } | null)?.offline_pay_note ?? "");
  return (
    <div className="max-w-[720px]">
      <Section title="Fees" desc="Where admission fees are collected and how applicants pay at the office.">
        <ActionForm action={saveFeeSettings} className="space-y-4">
          <div>
            <label htmlFor="fin_org" className={labelCls}>Finance organisation that takes admission fees</label>
            {list.length ? (
              <select id="fin_org" name="fin_org" defaultValue={chosen?.org_id ?? ""} className={inputCls}>
                <option value="">Choose automatically (only when there is one)</option>
                {list.map((c) => <option key={c.org_id} value={c.org_id}>{c.name}</option>)}
              </select>
            ) : <p className="text-[13.5px] text-cx-muted">No Eternity Finance organisation is set up for this account yet.</p>}
            {chosen && <p className="mt-1.5 text-[13px] text-cx-muted">{chosen.gateway ? `Online payments go through ${chosen.gateway}.` : "No gateway switched on yet. Switch one on in Eternity Finance, Fees, Gateways."}</p>}
          </div>
          <div>
            <label htmlFor="note" className={labelCls}>How to pay at the office</label>
            <textarea id="note" name="note" rows={3} maxLength={500} defaultValue={note} placeholder="Pay by cash or UPI at the admissions counter, 10 am to 4 pm." className={inputCls} />
            <p className="mt-1 text-[12.5px] text-cx-muted">Shown to applicants next to their fee. Up to 500 characters.</p>
          </div>
          <Submit className={btnPrimary} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>
    </div>
  );
}
