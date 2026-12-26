import { headers } from "next/headers";
import { bankCtx } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, labelCls, btnGhost, btnPrimary, btnDanger } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveGateway, removeGateway, testGateway } from "../../actions";
import { WebhookSecret } from "../../../fees/gateways/webhook-secret";

export const metadata = { title: "Razorpay for payment links" };

export default async function Page() {
  const ctx = await bankCtx("secret");
  const l = loose(ctx.db);
  const [{ data: gw }, { data: accts }] = await Promise.all([
    l.rpc("gateway_get", { p_org: ctx.org.id }),
    l.from("account").select("id, code, name").eq("org_id", ctx.org.id).in("account_type", ["bank", "cash"]).eq("active", true).order("code"),
  ]);
  const host = (await headers()).get("host") ?? "finance.campustwin.org";
  const url = `https://${host}/api/bank/razorpay/${ctx.org.id}`;
  const g = gw ?? { connected: false };
  return (
    <div>
      <PageHeader title="Razorpay for payment links" sub="Your own Razorpay account. Eternity creates payment links with your keys; Razorpay pays out to your bank. We never hold the money." />
      <div className="grid max-w-5xl items-start gap-4 lg:grid-cols-2">
        <Section title={g.connected ? `Connected (${g.mode} mode)` : "Connect"}>
          <ActionForm action={saveGateway} className="grid gap-3">
            <div><label className={labelCls} htmlFor="g-k">Key id</label><input id="g-k" name="key_id" defaultValue={g.key_id ?? ""} className={inputCls} placeholder="rzp_test_..." required /></div>
            <div><label className={labelCls} htmlFor="g-s">Key secret</label><input id="g-s" name="key_secret" type="password" autoComplete="off" required={!g.hints?.key_secret} className={inputCls} placeholder={g.hints?.key_secret ? `saved, ends ${g.hints.key_secret} (leave blank to keep)` : ""} /></div>
            {ctx.books && (   // Finance Basic (0864) keeps no ledger accounts
              <div><label className={labelCls} htmlFor="g-a">Payments settle into</label>
                <select id="g-a" name="receipt_account" defaultValue={g.receipt_account ?? ""} className={inputCls}><option value="">Choose when making a receipt</option>{((accts ?? []) as { id: number; code: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
            )}
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="enabled" defaultChecked={g.enabled ?? true} /> Payment links are on</label>
            <div><label className={labelCls} htmlFor="g-c">Live keys only: type the organisation name to confirm</label><input id="g-c" name="confirm" className={inputCls} placeholder={ctx.org.name} autoComplete="off" /></div>
            <div><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
          </ActionForm>
          {g.connected && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-cx-line pt-4">
              <ActionForm action={testGateway}><Submit className={btnGhost} pending="Testing">Test connection</Submit></ActionForm>
              <ActionForm action={removeGateway}><Submit className={btnDanger}>Disconnect and delete keys</Submit></ActionForm>
              <p className="w-full text-[12.5px] text-cx-muted">{g.tested_at ? `Last test ${g.tested_ok ? "passed" : "failed"}.` : "Not tested yet."} Secrets are kept in an encrypted vault and are never shown again.</p>
            </div>
          )}
        </Section>
        <Section title="Make status update by itself (webhook)">
          <ol className="list-decimal space-y-2 pl-5 text-[13.5px] text-cx-text-2">
            <li>In the Razorpay dashboard open Settings, Webhooks, Add new webhook.</li>
            <li>URL: <code className="break-all rounded bg-cx-raised px-1">{url}</code></li>
            <li>Pick the payment link events (paid, partially paid, expired, cancelled) and paste the webhook secret made here. Online fee payments use the same secret.</li>
          </ol>
          {g.connected && g.id ? <WebhookSecret id={g.id} saved={!!g.hints?.webhook_secret} hint={g.hints?.webhook_secret} /> : <p className="mt-3 text-[12.5px] text-cx-muted">Connect first; then make the webhook secret here.</p>}
          <p className="mt-3 text-[12.5px] text-cx-muted">Without the webhook, press Check status next to a link.</p>
        </Section>
      </div>
    </div>
  );
}
