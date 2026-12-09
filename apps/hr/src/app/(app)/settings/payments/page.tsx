import { headers } from "next/headers";
import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ADAPTERS, PROVIDER_IDS, adapterFor } from "@/lib/payouts";
import { Section, inputCls, labelCls, btnGhost, btnPrimary, btnDanger } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePayout, testPayout, disconnectPayout } from "./actions";

export const metadata = { title: "Salary payments" };
export const dynamic = "force-dynamic";

type Setting = { connected: boolean; provider?: string; mode?: string; config?: Record<string, string>; hints?: Record<string, string>; tested_at?: string | null; tested_ok?: boolean | null };

// Each organisation connects its OWN account with a payout provider. Eternity never holds the money and has no bank partnership.
export default async function SalaryPayments({ searchParams }: { searchParams: Promise<{ provider?: string }> }) {
  const ctx = await requireOwnerOrHead();
  const sp = await searchParams;
  const { data } = await loose(ctx.db).rpc("payout_get", { p_org: ctx.org.id });
  const s = (data ?? { connected: false }) as Setting;
  const a = adapterFor(sp.provider ?? s.provider ?? "") ?? ADAPTERS.razorpayx;
  const same = s.connected && s.provider === a.id;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const hook = `https://${host}/api/payouts/${a.id}/webhook`;

  return (
    <div className="max-w-[820px] space-y-4">
      <Section title="Pay salaries from Eternity HR" desc="You connect your own account with a payout provider. After a payroll run is approved, Accounts or the HR Head presses Pay salaries and the provider moves the money from your account to your employees. Eternity never holds your money and never sees your bank login.">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <div className="w-64"><label htmlFor="pv" className={labelCls}>Provider</label>
            <select id="pv" name="provider" defaultValue={a.id} className={inputCls}>{PROVIDER_IDS.map((id) => <option key={id} value={id}>{ADAPTERS[id].label}</option>)}</select></div>
          <button className={btnGhost}>Show fields</button>
        </form>
        {s.connected && <p className="mt-3 text-[13.5px] text-cx-text-2">Connected: {ADAPTERS[s.provider as keyof typeof ADAPTERS]?.label ?? s.provider}, {s.mode} mode.
          {s.tested_at ? ` Last test ${s.tested_ok ? "passed" : "failed"} on ${new Date(s.tested_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}.` : " Not tested yet."}</p>}
      </Section>

      <Section title={`${a.label} keys`} desc="Keys are stored encrypted and are never shown again, only the last 4 characters. Leave a key blank to keep the one saved.">
        <ActionForm action={savePayout} className="space-y-3">
          <input type="hidden" name="provider" value={a.id} />
          {a.fields.map((fd) => (
            <div key={fd.key}>
              <label htmlFor={`f-${fd.key}`} className={labelCls}>{fd.label}{same && fd.secret && s.hints?.[fd.key] ? ` (saved, ends ${s.hints[fd.key]})` : ""}</label>
              <input id={`f-${fd.key}`} name={fd.key} type={fd.secret ? "password" : "text"} autoComplete="off" maxLength={500}
                defaultValue={!fd.secret && same ? s.config?.[fd.key] ?? "" : ""} placeholder={fd.secret && same && s.hints?.[fd.key] ? "••••••••" : ""} className={inputCls} />
              {fd.help && <p className="mt-1 text-[12.5px] text-cx-muted">{fd.help}</p>}
            </div>
          ))}
          <div className="w-64"><label htmlFor="f-mode" className={labelCls}>Mode</label>
            <select required id="f-mode" name="mode" defaultValue={same ? s.mode : "test"} className={inputCls}>
              <option value="test">Test (no real money)</option><option value="live">Live (pays real salaries)</option></select></div>
          <div><label htmlFor="f-confirm" className={labelCls}>To use live mode, type your organisation name: {ctx.org.name}</label>
            <input id="f-confirm" name="confirm" autoComplete="off" className={inputCls} /></div>
          <p className="text-[12.5px] text-cx-muted">Live mode moves real money from your own account. Try the whole flow in test mode first. Never enter a card or UPI PIN here; none is needed.</p>
          <Submit className={btnPrimary} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>

      <Section title="Webhook" desc="Add this address in the provider's dashboard so payment results arrive on their own. Without it, press Refresh status on the payroll run.">
        <code className="block break-all rounded bg-cx-surface-2 px-3 py-2 text-[13px]">{hook}</code>
        <p className="mt-2 text-[12.5px] text-cx-muted">
          {a.signed ? "The message is checked against your own secret before it is used." : "This provider documents no signature, so a message is only used to look the payment up; the status is always asked from the provider."}
        </p>
        <p className="mt-2 text-[12.5px] text-cx-muted">Provider documents: {a.docs.map((d) => <span key={d} className="mr-3 break-all">{d}</span>)}</p>
      </Section>

      {s.connected && (
        <Section title="Check and disconnect">
          <div className="flex flex-wrap gap-3">
            <ActionForm action={testPayout}><Submit className={btnGhost} pending="Testing">Test connection</Submit></ActionForm>
            <ActionForm action={disconnectPayout}><Submit className={btnDanger} pending="Disconnecting">Disconnect and delete keys</Submit></ActionForm>
          </div>
          <p className="mt-2 text-[12.5px] text-cx-muted">{a.testHint} Every connect, test and disconnect is in the access log.</p>
        </Section>
      )}
    </div>
  );
}
