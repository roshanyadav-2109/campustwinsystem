"use client";
// The payment gateways of the institution: one table, each with its keys, its test and its switch at the side. A saved key is never
// shown again; Razorpay's webhook secret is shown once, when it is made.
// keysOnly: the IT coordinator's view (0991): add gateways, save keys and test; turning online payment on or off stays with the finance person.
import { useState } from "react";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { Btn } from "@/ui/parts";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Checkbox, Icon } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { State, useAct } from "@/components/student/records";
import { GATEWAY_CHOICES, CONNECTED, GATEWAY_FIELDS } from "@/core/payments/choices";
import { addGateway, saveGatewayKeys, setActiveGateway, saveRazorpayKeys, testGatewayConnection, saveHostedKeys } from "@/app/dashboard/settings/payments/actions";
import { CopyLine, LiveSwitch, PanelForm, SettingRow } from "./kit";

export type GatewayRow = { id: number; provider: string; label: string | null; mode: "live" | "test"; active: boolean; hasKeys: boolean; merchantId: string; keyId?: string; config?: Record<string, string>; updated_at: string; awaiting?: boolean };
const WAITING = "Waiting for a trial payment by CampusTwin";
// a gateway nobody has paid through yet may be saved and tested, never switched on for real payments (the database refuses, 1144)
const held = (g: GatewayRow) => !!g.awaiting && g.mode === "live";
type Act = ReturnType<typeof useAct>;
const company = (id: string) => GATEWAY_CHOICES.find((g) => g.id === id)?.label ?? id;
const called = (g: GatewayRow) => g.label || company(g.provider);

export function AddGateway({ act, first }: { act: Act; first: boolean }) {
  return <PanelButton label="Add a gateway" icon="plus"><AddForm act={act} first={first} /></PanelButton>;
}
function AddForm({ act, first }: { act: Act; first: boolean }) {
  const inst = useInst();
  const close = useClosePanel();
  const [f, setF] = useState({ provider: first ? "test" : "razorpay", mode: "live" as "live" | "test", label: "", merchantId: "" });
  const real = f.provider !== "test";
  return (
    <PanelForm act={act} save="Add the gateway" onSave={() => act.run(() => addGateway(f), close, "Gateway added")}>
      <Field label="Gateway" htmlFor="gw-p" hint={real ? undefined : "Try this one first. No real money moves."}><Select id="gw-p" required value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>{GATEWAY_CHOICES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</Select></Field>
      {real && <Field label="Money" htmlFor="gw-m"><Select id="gw-m" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as "live" | "test" })}><option value="live">Real payments</option><option value="test">The gateway&apos;s own test, no real money</option></Select></Field>}
      {real && <Field label="Merchant ID" htmlFor="gw-id" hint="If the gateway has given you one."><Input id="gw-id" value={f.merchantId} onChange={(e) => setF({ ...f, merchantId: e.target.value })} /></Field>}
      <Field label="Your own name for it" htmlFor="gw-l"><Input id="gw-l" value={f.label} placeholder={higherWords("School fees account", inst)} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
    </PanelForm>
  );
}

/** payer: who pays here, "parents" or "students". */
export function PaymentGateways({ gateways, webhookBase, keysOnly, payer, act }: { gateways: GatewayRow[]; webhookBase: string; keysOnly?: boolean; payer: string; act: Act }) {
  return (
    <Records label="Your gateways" none="No gateway yet. Add the test gateway first and try it, with no real money." onOpen={() => act.setProblem(null)}
      columns={[{ label: "Gateway", width: "30%" }, { label: "Money" }, { label: "Keys" }, { label: `Used by ${payer}`, align: "center" }]}
      rows={gateways.map((g) => ({
        id: g.id, name: called(g), find: company(g.provider), cells: [called(g), g.mode === "test" ? "Test only" : "Real payments", g.provider === "test" ? "Not needed" : g.hasKeys ? "Saved" : <State key="k" kind="act" word="Not saved yet" />, g.active ? <State key="a" kind="ok" word={`Used by ${payer}`} /> : held(g) ? <State key="w" kind="act" word={WAITING} /> : "No"],
        body: <Gateway g={g} webhookBase={webhookBase} keysOnly={keysOnly} payer={payer} act={act} />,
      }))} />
  );
}

function Gateway({ g, webhookBase, keysOnly, payer, act }: { g: GatewayRow; webhookBase: string; keysOnly?: boolean; payer: string; act: Act }) {
  const test = useAct();
  const fields = GATEWAY_FIELDS[g.provider];
  return (
    <div className="space-y-8">
      <Facts facts={[["Gateway", company(g.provider)], ["Money", g.mode === "test" ? "Test only, no real money" : "Real payments"], ["Merchant ID", g.merchantId], [`Used by ${payer}`, keysOnly && (g.active ? "Yes" : "No")]]} />
      {!CONNECTED.has(g.provider) && <p>CampusTwin connects {company(g.provider)} for you. Save your keys here, and we tell you when it is ready.</p>}
      {held(g) && <p className="kc-warn"><Icon name="warning-circle" size={18} />{WAITING}</p>}
      {!keysOnly && !held(g) && (
        <SettingRow label={`Use it for ${payer}`} help="One gateway is used at a time. Turning this on turns the other one off.">
          <LiveSwitch checked={g.active} label={`Use ${called(g)} for ${payer}`} save={(on) => setActiveGateway(on ? g.id : null)}
            askOff={{ title: "Stop online payment?", text: `${payer[0].toUpperCase()}${payer.slice(1)} can no longer pay fees online until you turn a gateway on again.`, confirm: "Turn off" }} />
        </SettingRow>
      )}
      {g.provider === "razorpay" && <RazorpayKeys g={g} webhookBase={webhookBase} act={act} />}
      {fields && <HostedKeys g={g} webhookBase={webhookBase} act={act} />}
      {g.provider !== "test" && g.provider !== "razorpay" && !fields && <OtherKeys g={g} act={act} />}
      {g.hasKeys && (g.provider === "razorpay" || fields) && (
        <section>
          <h3 className="t-h2 mb-1 text-ink-900">Test the connection</h3>
          <p className="mb-3">It only asks the gateway to answer. No money moves.</p>
          <Btn disabled={test.pending} onClick={() => test.run(() => testGatewayConnection(g.id), undefined, "Connected")}>{test.pending ? "Testing" : "Test now"}</Btn>
          {test.problem ? <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{test.problem}</p> : test.said && <p role="status" className="mt-3">{test.said.text}</p>}
        </section>
      )}
    </div>
  );
}

const Kept = ({ on }: { on: boolean }) => (on ? <p>Keys are saved. Enter new ones only to replace them. A saved key is never shown again.</p> : <p>Keys are kept safely and are never shown again.</p>);

// Razorpay: Key ID (public) and Key Secret (stored in the vault, never shown again). The webhook secret is made by
// CampusTwin and shown once, to paste into Razorpay.
function RazorpayKeys({ g, webhookBase, act }: { g: GatewayRow; webhookBase: string; act: Act }) {
  const [f, setF] = useState({ keyId: g.keyId ?? "", keySecret: "" });
  const [fresh, setFresh] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const save = () => act.run(async () => {
    const r = await saveRazorpayKeys(g.id, { ...f, newWebhookSecret: fresh });
    if (r.ok) { setF({ ...f, keySecret: "" }); setFresh(false); setShown(r.webhookSecret ?? null); }
    return r;
  }, undefined, "Keys saved");
  return (
    <>
      <section>
        <h3 className="t-h2 mb-2 text-ink-900">Keys</h3>
        <PanelForm act={act} save="Save the keys" ready={!!f.keyId.trim() && !!f.keySecret.trim()} onSave={save}>
          <Kept on={g.hasKeys} />
          <Field label="Key ID" htmlFor="rz-id" hint={g.mode === "test" ? "Starts with rzp_test_" : "Starts with rzp_live_"}><Input id="rz-id" required autoComplete="off" spellCheck={false} value={f.keyId} onChange={(e) => setF({ ...f, keyId: e.target.value })} /></Field>
          <Field label="Key Secret" htmlFor="rz-ks" hint="In Razorpay: Account & Settings, API keys, Generate key. It is shown there only once, so paste it here at once."><Input id="rz-ks" required type="password" autoComplete="new-password" spellCheck={false} value={f.keySecret} onChange={(e) => setF({ ...f, keySecret: e.target.value })} /></Field>
          {g.hasKeys && <Checkbox className="flex" label="Also make a new webhook secret" help="You then have to put it into Razorpay as well." checked={fresh} onChange={(e) => setFresh(e.target.checked)} />}
        </PanelForm>
      </section>
      {shown && <section role="status"><h3 className="t-h2 mb-1 text-ink-900">Webhook secret</h3><p className="kc-warn mb-3"><Icon name="warning-circle" size={18} />Copy it now into Razorpay. It is shown only this once.</p><CopyLine label="Webhook secret" value={shown} /></section>}
      <section>
        <h3 className="t-h2 mb-2 text-ink-900">In Razorpay</h3>
        <p className="mb-3">Under Account &amp; Settings, Webhooks, add a webhook with this address.</p>
        <CopyLine label="Webhook address" value={`${webhookBase}/api/payments/webhook/razorpay`} />
        <p className="mt-3">Secret: the webhook secret shown here when you save the keys.</p>
        <p className="mt-3">Tick these events: payment.authorized, payment.captured, order.paid and refund.processed.</p>
      </section>
    </>
  );
}

const NOTICE: Record<string, string> = {
  payu: "Required for PayU: in PayU, Developers, Webhooks, add this address for Successful payments (Payments type). Without it, a payer who closes the page before returning may not be credited automatically.",
  cashfree: "Cashfree is told this address with each payment; nothing to set up.",
  easebuzz: "In Easebuzz, Settings, Webhooks: add this address for transactions.",
  ccavenue: "Nothing to set up: each payment is confirmed with CCAvenue's status service when the payer returns. In CCAvenue, register this website's address against the access code. If a payer closes the page before returning, the office can check the payment again.",
  hdfc: "In the SmartGateway dashboard, Settings, Webhooks: add this address for order events. In test mode the bank's sandbox (hdfcmaster) is used.",
  paytm: "In the Paytm dashboard, Webhooks: add this address for payment status.",
  sabpaisa: "In the SabPaisa dashboard, add this address as the webhook address.",
  instamojo: "Nothing to set up: Instamojo is told this address with each payment.",
};
// Keys of PayU, Cashfree, Easebuzz, CCAvenue, HDFC: public fields are shown again; secrets never are.
function HostedKeys({ g, webhookBase, act }: { g: GatewayRow; webhookBase: string; act: Act }) {
  const fields = GATEWAY_FIELDS[g.provider] ?? [];
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.name, f.secret ? "" : g.config?.[f.name] ?? ""])));
  const save = () => act.run(() => saveHostedKeys(g.id, v), () => setV(Object.fromEntries(fields.map((f) => [f.name, f.secret ? "" : v[f.name]]))), "Keys saved");
  return (
    <>
      <section>
        <h3 className="t-h2 mb-2 text-ink-900">Keys</h3>
        <PanelForm act={act} save="Save the keys" ready={fields.every((f) => !!(v[f.name] ?? "").trim())} onSave={save}>
          <Kept on={g.hasKeys} />
          {fields.map((f) => <Field key={f.name} label={f.label} htmlFor={`gk-${f.name}`} hint={f.hint}><Input id={`gk-${f.name}`} required type={f.secret ? "password" : "text"} autoComplete={f.secret ? "new-password" : "off"} spellCheck={false} value={v[f.name] ?? ""} onChange={(e) => setV({ ...v, [f.name]: e.target.value })} /></Field>)}
        </PanelForm>
      </section>
      <section><h3 className="t-h2 mb-2 text-ink-900">Address for payment notices</h3><CopyLine label="Address for payment notices" value={`${webhookBase}/api/payments/webhook/${g.provider}`} />{NOTICE[g.provider] && <p className="mt-3">{NOTICE[g.provider]}</p>}</section>
    </>
  );
}

function OtherKeys({ g, act }: { g: GatewayRow; act: Act }) {
  const [keys, setKeys] = useState("");
  return (
    <section>
      <h3 className="t-h2 mb-2 text-ink-900">Keys</h3>
      <PanelForm act={act} save="Save the keys" ready={!!keys.trim()} onSave={() => act.run(() => saveGatewayKeys(g.id, keys), () => setKeys(""), "Keys saved")}>
        <Kept on={g.hasKeys} />
        <Field label="Keys from your gateway" htmlFor="gk-any" hint="Written as {&quot;key_id&quot;: &quot;...&quot;, &quot;key_secret&quot;: &quot;...&quot;}. Your gateway or CampusTwin support can help."><Textarea id="gk-any" required rows={4} value={keys} autoComplete="off" spellCheck={false} onChange={(e) => setKeys(e.target.value)} /></Field>
      </PanelForm>
    </section>
  );
}
