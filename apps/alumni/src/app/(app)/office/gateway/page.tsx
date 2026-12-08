import { headers } from "next/headers";
import { requireMoney } from "@/lib/giving-access";
import { loose } from "@/lib/loose";
import { GATEWAY_CHOICES } from "@/lib/payments/choices";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Status, btnPrimary, btnGhost, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { confirmEntity, saveEntity, saveGateway, saveGatewaySecret } from "../../giving/actions";

export const metadata = { title: "Payments" };

type Gw = { provider: string; mode: string; config: Record<string, string>; secret_set: boolean; webhook_public_id: string; updated_at: string };
type Ent = { id: number; name: string; kind: string; address: string | null; pan: string | null; reg_80g: string | null; reg_80g_valid_until: string | null; fcra_registered: boolean; fcra_number: string | null; fcra_valid_until: string | null; receipt_prefix: string; is_default: boolean; confirmed_at: string | null };

export default async function Gateway() {
  const { db, org, isOwner, billing } = await requireMoney();
  const l = loose(db);
  const [{ data: g }, { data: ents }] = await Promise.all([l.rpc("gateway_view", { p_org: org.id }), l.from("issuing_entity").select("*").eq("org_id", org.id).order("is_default", { ascending: false }).order("name")]);
  const gw = ((g ?? [])[0] ?? null) as Gw | null;
  const choice = GATEWAY_CHOICES.find((c) => c.id === gw?.provider);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const hook = gw && choice?.webhook ? `${/^localhost|^127\./.test(host) ? "http" : "https"}://${host}/api/pay/webhook/${gw.provider}/${gw.webhook_public_id}` : null;
  const entities = (ents ?? []) as Ent[];
  const canConfirm = isOwner || billing.platformOwner;

  return (
    <div>
      <PageHeader title="Payments" keep sub="Money goes to your own account. Eternity never holds funds." />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Section title="Payment gateway" keep desc="Enter your own merchant details. Start with the test gateway to try the whole flow with no money.">
            <p className="mb-3"><Status tone={gw && gw.provider !== "off" ? "ok" : "off"}>{gw && gw.provider !== "off" ? `${choice?.label ?? gw.provider}, ${gw.mode}` : "Online payment is off"}</Status></p>
            <ActionForm action={saveGateway} className="space-y-3">
              <div>
                <label htmlFor="provider" className={labelCls}>Gateway</label>
                <select id="provider" name="provider" defaultValue={gw?.provider ?? "off"} className={inputCls}>
                  <option value="off">Off (no online payment)</option>
                  {GATEWAY_CHOICES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="mode" className={labelCls}>Mode</label>
                <select id="mode" name="mode" defaultValue={gw?.mode ?? "test"} className={inputCls}><option value="test">Test (test gateway only)</option><option value="sandbox">Sandbox (gateway test keys)</option><option value="live">Live (real money)</option></select>
              </div>
              <div>
                <label htmlFor="merchant_id" className={labelCls}>Merchant id (for the gateway chosen: key id, merchant key, app id or client id)</label>
                <input id="merchant_id" name="merchant_id" defaultValue={Object.values(gw?.config ?? {})[0] ?? ""} autoComplete="off" className={inputCls} />
              </div>
              <Submit className={btnPrimary} pending="Saving">Save</Submit>
            </ActionForm>
            <ul className="mt-4 space-y-1.5 text-[12.5px] leading-5 text-cx-muted">{GATEWAY_CHOICES.map((c) => <li key={c.id}><b className="font-medium text-cx-text-2">{c.label}.</b> {c.note}</li>)}</ul>
          </Section>

          <Section title="Keys" keep desc="Stored in a vault, never shown again and never sent to the browser. Saving new keys replaces the old ones.">
            <p className="mb-3"><Status tone={gw?.secret_set ? "ok" : "off"}>{gw?.secret_set ? "Keys are saved" : "No keys saved yet"}</Status></p>
            <ActionForm action={saveGatewaySecret} reset className="space-y-3">
              <div><label htmlFor="key_secret" className={labelCls}>{choice?.secretLabel ?? "Key secret"}</label><input required id="key_secret" name="key_secret" type="password" autoComplete="new-password" className={inputCls} /></div>
              <div><label htmlFor="webhook_secret" className={labelCls}>Webhook secret (Razorpay)</label><input id="webhook_secret" name="webhook_secret" type="password" autoComplete="new-password" className={inputCls} /></div>
              <Submit className={btnGhost} pending="Saving">Save keys</Submit>
            </ActionForm>
            {hook && (
              <div className="mt-4">
                <p className={labelCls}>Webhook address for your gateway dashboard</p>
                <code className="block break-all rounded-md border border-cx-line bg-cx-raised px-2.5 py-2 text-[12.5px] text-cx-text">{hook}</code>
                <p className="mt-1 text-[12px] text-cx-muted">Notices must be signed with your secret above. This is how a payment is recorded even if the donor closes the page.</p>
              </div>
            )}
          </Section>
        </div>

        <Section title="Who signs the receipts" keep desc="The institution or its Alumni Association, each with its own PAN, 80G and FCRA numbers. Confirm only after checking a receipt preview with your CA.">
          <ul className="space-y-4">
            {entities.map((e) => (
              <li key={e.id} className="rounded-lg border border-cx-line p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[14.5px] font-semibold text-cx-text">{e.name}{e.is_default ? " (default)" : ""}</p>
                  {e.confirmed_at ? <Status tone="ok">Confirmed {fmtDate(e.confirmed_at.slice(0, 10))}</Status> : <Status tone="warn">Not confirmed: no 80G receipts yet</Status>}
                </div>
                <EntityForm e={e} />
                {!e.confirmed_at && canConfirm && (
                  <ActionForm action={confirmEntity} className="mt-2"><input type="hidden" name="id" value={e.id} /><Submit className={btnGhost} pending="Confirming">I have checked these details: confirm</Submit></ActionForm>
                )}
                {!e.confirmed_at && !canConfirm && <p className="mt-2 text-[12px] text-cx-muted">Only the owner can confirm.</p>}
              </li>
            ))}
            <li className="rounded-lg border border-dashed border-cx-line-strong p-4">
              <p className="mb-2 text-[14px] font-medium text-cx-text">{entities.length ? "Add another issuer" : "Add the first issuer"}</p>
              <EntityForm />
            </li>
          </ul>
        </Section>
      </div>
    </div>
  );
}

function EntityForm({ e }: { e?: Ent }) {
  const id = `e${e?.id ?? "new"}`;
  return (
    <ActionForm action={saveEntity} reset={!e} className="grid gap-2.5 sm:grid-cols-2">
      {e && <input type="hidden" name="id" value={e.id} />}
      <div className="sm:col-span-2"><label htmlFor={`${id}n`} className={labelCls}>Name on the receipt</label><input id={`${id}n`} name="name" required maxLength={200} defaultValue={e?.name} className={inputCls} /></div>
      <div><label htmlFor={`${id}k`} className={labelCls}>Kind</label><select id={`${id}k`} name="kind" defaultValue={e?.kind ?? "institution"} className={inputCls}><option value="institution">The institution</option><option value="association">The Alumni Association</option></select></div>
      <div><label htmlFor={`${id}p`} className={labelCls}>PAN</label><input id={`${id}p`} name="pan" maxLength={10} defaultValue={e?.pan ?? ""} className={`${inputCls} uppercase`} /></div>
      <div className="sm:col-span-2"><label htmlFor={`${id}a`} className={labelCls}>Address</label><textarea id={`${id}a`} name="address" rows={2} maxLength={500} defaultValue={e?.address ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`${id}r`} className={labelCls}>80G registration number</label><input id={`${id}r`} name="reg_80g" maxLength={60} defaultValue={e?.reg_80g ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`${id}v`} className={labelCls}>80G valid until</label><input id={`${id}v`} name="reg_80g_valid_until" type="date" defaultValue={e?.reg_80g_valid_until ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`${id}f`} className={labelCls}>FCRA number</label><input id={`${id}f`} name="fcra_number" maxLength={40} defaultValue={e?.fcra_number ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`${id}fv`} className={labelCls}>FCRA valid until</label><input id={`${id}fv`} name="fcra_valid_until" type="date" defaultValue={e?.fcra_valid_until ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`${id}x`} className={labelCls}>Receipt prefix</label><input id={`${id}x`} name="receipt_prefix" maxLength={8} defaultValue={e?.receipt_prefix ?? "80G"} className={`${inputCls} uppercase`} /></div>
      <div className="flex flex-col justify-end gap-1.5">
        <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="fcra" defaultChecked={e?.fcra_registered} className="h-4 w-4 accent-cx-text" /> Registered under FCRA (may accept foreign donations)</label>
        <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="is_default" defaultChecked={e?.is_default} className="h-4 w-4 accent-cx-text" /> Default issuer</label>
      </div>
      <div className="sm:col-span-2"><Submit className={btnGhost} pending="Saving">{e ? "Save changes" : "Add issuer"}</Submit><span className="ml-3 text-[12px] text-cx-faint">Changing any number needs the owner to confirm again.</span></div>
    </ActionForm>
  );
}
