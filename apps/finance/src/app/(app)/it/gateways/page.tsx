import { headers } from "next/headers";
import { requireIt } from "@/lib/context";
import { loose } from "@/lib/loose";
import { relayConfigured, RELAY_ADDRESS } from "@/lib/gateway-relay";
import { RelayAddress } from "@/components/relay-address";
import { fmtDate } from "@/lib/format";
import { FIELDS, PROVIDERS, PROVIDER_LABEL } from "@/lib/gateways";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { itAddGateway, itSaveGatewayKeys, itTestGateway, itRemoveGateway } from "./actions";
import { ItWebhookSecret } from "./webhook-secret";

export const metadata = { title: "Payment gateway setup" };
export const dynamic = "force-dynamic";

type Gw = { id: number; provider: string; label: string | null; mode: string; active: boolean; config: Record<string, string>;
  hints: Record<string, string>; ready: boolean; tested_at: string | null; tested_ok: boolean | null; orders: number };

// The IT coordinator's side of the payment gateways (0973): the technical setup only. Which account payments settle into,
// switching online payment on and the gateway application stay with the account owner and the Finance Head.
export default async function ItGateways() {
  const ctx = await requireIt();
  const [{ data, error }, { data: untried }] = await Promise.all([loose(ctx.db).rpc("fee_gw_list", { p_org: ctx.org.id }), ctx.db.schema("public" as never).rpc("gateways_awaiting_trial" as never)]);
  const gws = (error ? [] : (data ?? [])) as Gw[];
  const host = (await headers()).get("host") ?? "finance.campustwin.org";
  const campus = host.replace(/^finance\./, "");
  const can = !ctx.readOnly;
  return (
    <div>
      <PageHeader title="Payment gateway setup" sub="Keys, test or live mode, the webhook secret and a connection test. Switching online payment on and where the money settles stay with the account owner and the Finance Head." />
      {relayConfigured() && <RelayAddress address={RELAY_ADDRESS} />}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {gws.map((g) => {
          const fields = FIELDS[g.provider] ?? [];
          return (
            <Section key={g.id} title={`${g.label ?? PROVIDER_LABEL[g.provider] ?? g.provider}${g.mode === "test" ? " (test mode)" : " (live)"}`}
              right={<Status tone={g.active ? "ok" : g.ready ? "warn" : "off"}>{g.active ? "Taking payments" : g.ready ? "Ready" : "Keys needed"}</Status>}>
              {g.mode === "live" && ((untried ?? []) as unknown as string[]).includes(g.provider) && <p className="mb-3"><Status tone="warn">Waiting for a trial payment by CampusTwin</Status></p>}
              {can && fields.length > 0 && (
                <ActionForm action={itSaveGatewayKeys} className="grid gap-3">
                  <input type="hidden" name="id" value={g.id} /><input type="hidden" name="provider" value={g.provider} />
                  {fields.map((f) => (
                    <div key={f.name}>
                      <label className={labelCls} htmlFor={`k-${g.id}-${f.name}`}>{f.label}{f.optional ? " (optional)" : ""}</label>
                      {f.secret
                        ? <input id={`k-${g.id}-${f.name}`} name={f.name} type="password" autoComplete="off" className={inputCls} placeholder={g.hints[f.name] ? `Saved, ends ${g.hints[f.name]} (blank keeps it)` : ""} />
                        : <input id={`k-${g.id}-${f.name}`} name={f.name} defaultValue={g.config[f.name] ?? ""} className={inputCls} autoComplete="off" />}
                      {f.hint && <p className="mt-1 text-[12px] text-cx-faint">{f.hint}</p>}
                    </div>
                  ))}
                  {g.mode === "live" && !g.ready && (
                    <div><label className={labelCls} htmlFor={`k-${g.id}-c`}>Live keys: type the organisation name to confirm</label>
                      <input id={`k-${g.id}-c`} name="confirm" className={inputCls} placeholder={ctx.org.name} autoComplete="off" /></div>
                  )}
                  <div><Submit className={btnPrimary} pending="Saving">Save keys</Submit></div>
                </ActionForm>
              )}
              {g.provider === "test" && <p className="text-[13.5px] text-cx-text-2">Families see a page with Pay and Cancel; no money moves.</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {can && g.ready && g.provider !== "test" && <ActionForm action={itTestGateway}><input type="hidden" name="id" value={g.id} /><Submit className={btnGhost} pending="Testing">Test connection</Submit></ActionForm>}
                {can && !g.active && g.orders === 0 && <ActionForm action={itRemoveGateway}><input type="hidden" name="id" value={g.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                {g.tested_at && <span className="text-[12.5px] text-cx-muted">Tested {fmtDate(g.tested_at.slice(0, 10))}: {g.tested_ok ? "passed" : "failed"}</span>}
              </div>
              {g.provider === "razorpay" && can && (
                <>
                  <p className="mt-3 text-[12.5px] text-cx-muted">Razorpay webhook (Settings, Webhooks): <span className="break-all text-cx-text-2">https://{campus}/api/payments/webhook/razorpay</span>, events payment.captured, order.paid and refund.processed, with the webhook secret made here.</p>
                  <ItWebhookSecret id={g.id} saved={!!g.hints.webhook_secret} hint={g.hints.webhook_secret} />
                </>
              )}
            </Section>
          );
        })}
        {can && (
          <Section title="Add a gateway">
            <ActionForm action={itAddGateway} reset className="grid gap-3">
              <div><label className={labelCls} htmlFor="g-p">Gateway</label>
                <select required id="g-p" name="provider" className={inputCls}>{PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="g-m">Mode</label>
                <select required id="g-m" name="mode" defaultValue="test" className={inputCls}><option value="test">Test (the gateway sandbox)</option><option value="live">Live (real payments)</option></select></div>
              <div><label className={labelCls} htmlFor="g-l">Name (optional)</label><input id="g-l" name="label" className={inputCls} maxLength={60} /></div>
              <div><Submit className={btnPrimary} pending="Adding">Add</Submit></div>
            </ActionForm>
          </Section>
        )}
        {error && <Section><Empty>The gateways could not be read.</Empty></Section>}
        {!gws.length && !can && !error && <Section><Empty>No gateway yet.</Empty></Section>}
      </div>
    </div>
  );
}
