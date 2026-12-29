import Link from "next/link";
import { headers } from "next/headers";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { relayConfigured, RELAY_ADDRESS } from "@/lib/gateway-relay";
import { RelayAddress } from "@/components/relay-address";
import { fmtDate } from "@/lib/format";
import { FIELDS, PROVIDERS, PROVIDER_LABEL, ENTITY_TYPES } from "@/lib/gateways";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addGateway, saveGatewayKeys, testGateway, activateGateway, removeGateway, saveGatewayProfile } from "../online-actions";
import { InstantRecording, type Hook } from "./instant";
import { BankAccountForm } from "@/components/bank-account-form";
import { GENERIC_BANK } from "@/lib/bank/names";

export const metadata = { title: "Online payment companies" };

type Gw = { id: number; provider: string; label: string | null; mode: string; active: boolean; enabled: boolean; config: Record<string, string>;
  hints: Record<string, string>; ready: boolean; receipt_account: number | null; tested_at: string | null; tested_ok: boolean | null; orders: number };
type Profile = { legal_name: string | null; entity_type: string | null; registration_no: string | null; gstin: string | null; contact_name: string | null;
  contact_phone: string | null; contact_email: string | null; address: string | null; admission_refundable: boolean; refund_days: number;
  hostel_rule: string | null; transport_rule: string | null; extra_terms: string | null; grievance_name: string | null } | null;

// 0864 (G9, owner decision D11): the institution's own gateways live with its Finance books. Families pay in CampusTwin (Pay buttons
// on their bills, and the application fee on the admission pages); the money goes straight to the institution's merchant account.
export default async function Gateways() {
  const ctx = await feeCtx("setup");
  const l = loose(ctx.db);
  const keys = ctx.hasAny(["owner", "finance_head"]) && !ctx.readOnly;
  const [{ data: list }, { data: prof }, { data: accts }, { data: hooks }, { data: waiting }, { data: untried }] = await Promise.all([
    l.rpc("fee_gw_list", { p_org: ctx.org.id }),
    l.from("gateway_profile").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    ctx.books ? l.from("account").select("id, name").eq("org_id", ctx.org.id).eq("account_type", "bank").eq("is_group", false).eq("active", true).order("code")
      : Promise.resolve({ data: [] }),
    l.rpc("gateway_hooks", { p_org: ctx.org.id }),        // 1077: instant recording
    l.rpc("gateway_review_count", { p_org: ctx.org.id }),
    ctx.db.schema("public" as never).rpc("gateways_awaiting_trial" as never),
  ]);
  const gws = (list ?? []) as Gw[];
  const p = (prof ?? null) as Profile;
  const accounts = (accts ?? []) as { id: number; name: string }[];
  // only the chart's untouched "Main bank account" (or none): ask for the real one, right here
  let noRealBank = accounts.length === 0;
  if (ctx.books && accounts.length === 1 && accounts[0].name === GENERIC_BANK) {
    const { count } = await l.from("gl_entry").select("account_id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("account_id", accounts[0].id);
    noRealBank = !count;
  }
  const settlesInto = (saved: number | null) => [saved, ctx.fs?.default_bank_account].find((id) => id != null && accounts.some((a) => a.id === id)) ?? accounts[0]?.id;
  const active = gws.find((g) => g.active);
  const host = (await headers()).get("host") ?? "finance.campustwin.org";
  return (
    <div>
      <PageHeader title="Online payment companies" sub={active ? `Online payment is on through ${PROVIDER_LABEL[active.provider] ?? active.provider}${active.mode === "test" ? " (test mode)" : ""}.` : "Online payment is off. Families pay at the counter."}>
        {Number(waiting) > 0 && <Link href="/fees/gateways/review" className={btnGhost}>To review ({Number(waiting)})</Link>}
        {keys && active && <ActionForm action={activateGateway}><input type="hidden" name="id" value="" /><Submit className={btnGhost} pending="Switching off">Switch online payment off</Submit></ActionForm>}
      </PageHeader>

      {relayConfigured() && <RelayAddress address={RELAY_ADDRESS} />}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {gws.map((g) => {
          const fields = FIELDS[g.provider] ?? [];
          const name = PROVIDER_LABEL[g.provider] ?? g.provider;
          // nobody has paid through it yet: saved and tested, never switched on for real payments (the database refuses, 1144)
          const held = g.mode === "live" && ((untried ?? []) as unknown as string[]).includes(g.provider);
          const hint = `${name} pays out to the bank account you linked in your ${name} dashboard (Settlements > Bank account).`;
          return (
            <Section key={g.id} title={`${g.label ?? PROVIDER_LABEL[g.provider] ?? g.provider}${g.mode === "test" ? " (test mode)" : ""}`}
              right={<Status tone={g.active ? "ok" : g.ready ? "warn" : "off"}>{g.active ? "Taking payments" : g.ready ? "Ready" : "Keys needed"}</Status>}>
              {keys && fields.length > 0 && (
                <ActionForm action={saveGatewayKeys} className="grid gap-3">
                  <input type="hidden" name="id" value={g.id} /><input type="hidden" name="provider" value={g.provider} />
                  {fields.map((f) => (
                    <div key={f.name}>
                      <label className={labelCls} htmlFor={`k-${g.id}-${f.name}`}>{f.label}{f.optional ? " (optional)" : ""}</label>
                      {f.secret
                        ? <input id={`k-${g.id}-${f.name}`} name={f.name} type="password" autoComplete="off" className={inputCls} placeholder={g.hints[f.name] ? `Saved, ends ${g.hints[f.name]} (blank keeps it)` : ""} />
                        : <input id={`k-${g.id}-${f.name}`} name={f.name} defaultValue={g.config[f.name] ?? ""} className={inputCls} autoComplete="off" />}
                    </div>
                  ))}
                  {ctx.books && (noRealBank
                    ? <input type="hidden" name="receipt_account" value={g.receipt_account ?? ""} />
                    : <div><label className={labelCls} htmlFor={`k-${g.id}-acc`}>Payments settle into</label>
                        <select id={`k-${g.id}-acc`} name="receipt_account" key={settlesInto(g.receipt_account)} defaultValue={settlesInto(g.receipt_account)} className={inputCls}>
                          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </select>
                        <p className="mt-1 text-[12.5px] leading-5 text-cx-muted">{hint}</p></div>
                  )}
                  {g.mode === "live" && !g.ready && (
                    <div><label className={labelCls} htmlFor={`k-${g.id}-c`}>Live keys: type the organisation name to confirm</label>
                      <input id={`k-${g.id}-c`} name="confirm" className={inputCls} placeholder={ctx.org.name} autoComplete="off" /></div>
                  )}
                  <div><Submit className={btnPrimary} pending="Saving">Save keys</Submit></div>
                </ActionForm>
              )}
              {keys && ctx.books && noRealBank && fields.length > 0 && (
                <div className="mt-5 border-t border-cx-line pt-4">
                  <h3 className="mb-3 text-[14px] font-semibold text-cx-text">Add the bank account your {name} settles into</h3>
                  <BankAccountForm id={`gw-${g.id}`} gateway={g.id} hint={hint} />
                </div>
              )}
              {g.provider === "test" && <p className="text-[13.5px] text-cx-text-2">Families see a page with Pay and Cancel; no money moves. For demo institutions only.</p>}
              {!keys && fields.length > 0 && <p className="text-[13.5px] text-cx-text-2">{g.ready ? "Keys saved." : "Keys not saved yet."} The account owner or a Finance Head changes them.</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {keys && <Link href={`/fees/gateways/import?gateway=${g.id}`} className={btnGhost}>Bring in past payments</Link>}
                {keys && g.ready && g.provider !== "test" && <ActionForm action={testGateway}><input type="hidden" name="id" value={g.id} /><Submit className={btnGhost} pending="Testing">Test connection</Submit></ActionForm>}
                {held && <Status tone="warn">Waiting for a trial payment by CampusTwin</Status>}
                {keys && g.ready && !g.active && !held && <ActionForm action={activateGateway}><input type="hidden" name="id" value={g.id} /><Submit className={btnPrimary} pending="Switching on">Take payments through this</Submit></ActionForm>}
                {keys && !g.active && g.orders === 0 && <ActionForm action={removeGateway}><input type="hidden" name="id" value={g.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                {g.tested_at && <span className="text-[12.5px] text-cx-muted">Tested {fmtDate(g.tested_at.slice(0, 10))}: {g.tested_ok ? "passed" : "failed"}</span>}
              </div>
              <InstantRecording gateway={g} hook={((hooks ?? []) as Hook[]).find((h) => h.gateway_id === g.id)} host={host} keys={keys} ready={g.ready} />
            </Section>
          );
        })}

        {keys && (
          <Section title="Add a gateway">
            <ActionForm action={addGateway} reset className="grid gap-3">
              <div><label className={labelCls} htmlFor="g-p">Gateway</label>
                <select required id="g-p" name="provider" className={inputCls}>{PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="g-m">Mode</label>
                <select required id="g-m" name="mode" className={inputCls}><option value="live">Live (real payments)</option><option value="test">Test (the gateway sandbox)</option></select></div>
              <div><label className={labelCls} htmlFor="g-l">Name (optional)</label><input id="g-l" name="label" className={inputCls} maxLength={60} /></div>
              <div><Submit className={btnPrimary} pending="Adding">Add</Submit></div>
            </ActionForm>
          </Section>
        )}
        {!gws.length && !keys && <Section><Empty>No gateway yet. The account owner or a Finance Head adds one.</Empty></Section>}
      </div>

      <div className="mt-4">
        <Section title="Gateway application and refund rules" desc="Gateways ask for these when you apply; the payment policy pages show them to families.">
          <ActionForm action={saveGatewayProfile} className="grid gap-3 md:grid-cols-2">
            <div><label className={labelCls} htmlFor="p-ln">Legal name</label><input id="p-ln" name="legal_name" defaultValue={p?.legal_name ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-et">Registered as</label>
              <select id="p-et" name="entity_type" defaultValue={p?.entity_type ?? ""} className={inputCls} disabled={!keys}><option value="">Choose</option>{ENTITY_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="p-rn">Registration number</label><input id="p-rn" name="registration_no" defaultValue={p?.registration_no ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-gs">GSTIN</label><input id="p-gs" name="gstin" defaultValue={p?.gstin ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-cn">Contact person</label><input id="p-cn" name="contact_name" defaultValue={p?.contact_name ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-cp">Contact phone</label><input id="p-cp" name="contact_phone" inputMode="tel" defaultValue={p?.contact_phone ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-ce">Contact email</label><input id="p-ce" name="contact_email" type="email" defaultValue={p?.contact_email ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-gn">Grievance officer</label><input id="p-gn" name="grievance_name" defaultValue={p?.grievance_name ?? ""} className={inputCls} disabled={!keys} /></div>
            <div className="md:col-span-2"><label className={labelCls} htmlFor="p-ad">Address</label><textarea id="p-ad" name="address" rows={2} defaultValue={p?.address ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-rd">Refunds paid within (days)</label><input id="p-rd" name="refund_days" inputMode="numeric" defaultValue={p?.refund_days ?? 15} className={inputCls} disabled={!keys} /></div>
            <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" name="admission_refundable" defaultChecked={p?.admission_refundable ?? false} disabled={!keys} /> The admission fee is refundable</label>
            <div><label className={labelCls} htmlFor="p-hr">Hostel refunds</label><input id="p-hr" name="hostel_rule" defaultValue={p?.hostel_rule ?? ""} className={inputCls} disabled={!keys} /></div>
            <div><label className={labelCls} htmlFor="p-tr">Transport refunds</label><input id="p-tr" name="transport_rule" defaultValue={p?.transport_rule ?? ""} className={inputCls} disabled={!keys} /></div>
            <div className="md:col-span-2"><label className={labelCls} htmlFor="p-xt">Other terms</label><textarea id="p-xt" name="extra_terms" rows={2} defaultValue={p?.extra_terms ?? ""} className={inputCls} disabled={!keys} /></div>
            {keys && <div className="md:col-span-2"><Submit className={btnPrimary} pending="Saving">Save</Submit></div>}
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
