import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, Chip, inputCls, labelCls, btnPrimary } from "@/components/ui";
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
    <div className="max-w-[1000px]">
      <ActionForm action={saveFeeSettings} className="space-y-4">
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title="Online fees" right={chosen?.gateway ? <Chip tone="ok">{chosen.gateway}</Chip> : <Chip tone="off">No gateway</Chip>}>
            <label htmlFor="fin_org" className={labelCls}>Finance organisation that takes admission fees</label>
            {list.length ? (
              <select id="fin_org" name="fin_org" defaultValue={chosen?.org_id ?? ""} className={inputCls}>
                <option value="">Choose automatically (only when there is one)</option>
                {list.map((c) => <option key={c.org_id} value={c.org_id}>{c.name}</option>)}
              </select>
            ) : <p className="text-[13.5px] text-cx-muted">No Eternity Finance organisation is set up yet.</p>}
            {chosen && !chosen.gateway && <p className="mt-1.5 text-[12.5px] text-cx-muted">Switch a gateway on in Eternity Finance, under Fees, Gateways.</p>}
          </Section>
          <Section title="At the office">
            <label htmlFor="note" className={labelCls}>How to pay, as applicants see it</label>
            <textarea id="note" name="note" rows={4} maxLength={500} defaultValue={note} placeholder="Pay by cash or UPI at the admissions counter, 10 am to 4 pm." className={inputCls} />
          </Section>
        </div>
        <Submit className={btnPrimary} pending="Saving">Save</Submit>
      </ActionForm>
    </div>
  );
}
