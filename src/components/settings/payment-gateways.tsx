"use client";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { GATEWAY_CHOICES, CONNECTED, GATEWAY_FIELDS } from "@/core/payments/choices";
import { addGateway, saveGatewayKeys, setActiveGateway, resolvePayment, saveRazorpayKeys, testGatewayConnection, saveHostedKeys } from "@/app/dashboard/settings/payments/actions";

export type GatewayRow = { id: number; provider: string; label: string | null; mode: "live" | "test"; active: boolean; hasKeys: boolean; merchantId: string; keyId?: string; config?: Record<string, string>; updated_at: string };
const name = (id: string) => GATEWAY_CHOICES.find((g) => g.id === id)?.label ?? id;

function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p>;
}

function GatewayCard({ g, webhookBase, keysOnly }: { g: GatewayRow; webhookBase: string; keysOnly?: boolean }) {
  const uid = useId();
  const [keys, setKeys] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const ready = CONNECTED.has(g.provider);
  return (
    <div className="rounded-md border border-hair p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[14px] font-medium text-ink-900">{g.label || name(g.provider)}{g.mode === "test" && <span className="ml-2 text-[12px] font-normal text-gold-700">test mode</span>}</p>
        {g.active ? <span className="text-[12px] font-medium text-up">On for parents</span> : <span className="text-[12px] text-ink-500">Off</span>}
        <span className="flex-1" />
        {keysOnly ? null : g.active
          ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await setActiveGateway(null); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>Switch off</Button>
          : <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await setActiveGateway(g.id); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>Use for parents</Button>}
      </div>
      {!ready && <p className="mt-1 text-[12px] text-ink-500">CampusTwin connects {name(g.provider)} for you. Save your merchant keys here; we will tell you when it is ready.</p>}
      {g.provider === "razorpay" && <RazorpayKeys g={g} webhookBase={webhookBase} onMsg={setMsg} />}
      {GATEWAY_FIELDS[g.provider] && <HostedKeys g={g} webhookBase={webhookBase} onMsg={setMsg} />}
      {g.provider !== "test" && g.provider !== "razorpay" && !GATEWAY_FIELDS[g.provider] && (
        <div className="mt-2 space-y-2">
          <Field label={g.hasKeys ? "Keys (saved; enter new ones to replace them)" : "Keys from your gateway"} htmlFor={`${uid}-k`} hint="As JSON, for example {&quot;key_id&quot;: &quot;...&quot;, &quot;key_secret&quot;: &quot;...&quot;}. Stored securely and never shown again.">
            <Textarea required id={`${uid}-k`} rows={2} value={keys} autoComplete="off" spellCheck={false} onChange={(e) => setKeys(e.target.value)} />
          </Field>
          <Button size="sm" variant="subtle" disabled={pending || !keys.trim()} onClick={() => start(async () => { const r = await saveGatewayKeys(g.id, keys); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); if (r.ok) setKeys(""); router.refresh(); })}>Save keys</Button>
        </div>
      )}
      <div className="mt-2"><Msg m={msg} /></div>
    </div>
  );
}

// keysOnly: the IT coordinator's view (0991): add gateways, save keys and test; switching online payment on or off stays with the finance person
export function PaymentGateways({ gateways, webhookBase, keysOnly }: { gateways: GatewayRow[]; webhookBase: string; keysOnly?: boolean }) {
  const inst = useInst();
  const uid = useId();
  const [provider, setProvider] = useState(gateways.length ? "razorpay" : "test");
  const [mode, setMode] = useState<"live" | "test">("live");
  const [label, setLabel] = useState("");
  const [merchant, setMerchant] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card>
      <CardHeader title="Your gateways" action={<span className="text-[12px] text-ink-500">One is used for parents at a time</span>} />
      <CardBody className="space-y-3">
        {gateways.length === 0 && <p className="text-[13px] text-ink-700">No gateway yet. Try the test gateway first, with no real money.</p>}
        {gateways.map((g) => <GatewayCard key={g.id} g={g} webhookBase={webhookBase} keysOnly={keysOnly} />)}
        <div className="grid gap-3 border-t border-hair pt-3 sm:grid-cols-4">
          <Field label="Add a gateway" htmlFor={`${uid}-p`}>
            <Select required id={`${uid}-p`} value={provider} onChange={(e) => setProvider(e.target.value)}>
              {GATEWAY_CHOICES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </Select>
          </Field>
          {provider !== "test" && (
            <Field label="Mode" htmlFor={`${uid}-m`}>
              <Select id={`${uid}-m`} value={mode} onChange={(e) => setMode(e.target.value as "live" | "test")}><option value="live">Live</option><option value="test">Gateway&apos;s test mode</option></Select>
            </Field>
          )}
          {provider !== "test" && <Field label="Merchant id (optional)" htmlFor={`${uid}-id`}><Input id={`${uid}-id`} value={merchant} onChange={(e) => setMerchant(e.target.value)} /></Field>}
          <Field label="Name (optional)" htmlFor={`${uid}-l`}><Input id={`${uid}-l`} value={label} placeholder={higherWords("For example: School fees account", inst)} onChange={(e) => setLabel(e.target.value)} /></Field>
        </div>
        <div className="flex items-center gap-3">
          <Button disabled={pending} onClick={() => start(async () => { const r = await addGateway({ provider, mode, label, merchantId: merchant }); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>Add gateway</Button>
          <Msg m={msg} />
        </div>
      </CardBody>
    </Card>
  );
}

// The office notes what it did about a payment that needed checking.
export function ResolvePayment({ orderId }: { orderId: number }) {
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!open) return <Button size="sm" variant="ghost" className="ml-2" onClick={() => setOpen(true)}>Resolve</Button>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <Input required className="h-8 w-80 text-[13px]" aria-label="What was done" placeholder="For example: refunded by bank transfer on 2 Dec" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button size="sm" disabled={pending || !note.trim()} onClick={() => start(async () => { const r = await resolvePayment(orderId, note); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>Save</Button>
      <Msg m={msg} />
    </div>
  );
}

// Razorpay: Key ID (public) and Key Secret (stored in the vault, never shown again). The webhook secret is made by
// CampusTwin and shown once, to paste into Razorpay.
function RazorpayKeys({ g, webhookBase, onMsg }: { g: GatewayRow; webhookBase: string; onMsg: (m: { ok: boolean; text: string } | null) => void }) {
  const uid = useId();
  const [f, setF] = useState({ keyId: g.keyId ?? "", keySecret: "" });
  const [fresh, setFresh] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const hook = `${webhookBase}/api/payments/webhook/razorpay`;
  return (
    <div className="mt-2 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Key ID" htmlFor={`${uid}-id`} hint={g.mode === "test" ? "Starts with rzp_test_" : "Starts with rzp_live_"}><Input required id={`${uid}-id`} autoComplete="off" spellCheck={false} value={f.keyId} onChange={(e) => setF({ ...f, keyId: e.target.value })} /></Field>
        <Field label={g.hasKeys ? "Key Secret (saved; enter to replace)" : "Key Secret"} htmlFor={`${uid}-ks`}><Input required id={`${uid}-ks`} type="password" autoComplete="new-password" spellCheck={false} value={f.keySecret} onChange={(e) => setF({ ...f, keySecret: e.target.value })} /></Field>
      </div>
      {g.hasKeys && <label className="flex items-center gap-2 text-[12px] text-ink-700"><input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />Also make a new webhook secret (then update it in Razorpay)</label>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="subtle" disabled={pending || !f.keyId.trim() || !f.keySecret.trim()} onClick={() => start(async () => { const r = await saveRazorpayKeys(g.id, { ...f, newWebhookSecret: fresh }); onMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); if (r.ok) { setF({ ...f, keySecret: "" }); setFresh(false); setShown(r.webhookSecret ?? null); } router.refresh(); })}>Save keys</Button>
        {g.hasKeys && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await testGatewayConnection(g.id); onMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); })}>Test connection</Button>}
      </div>
      {shown && <div className="rounded-sm border border-gold-500 bg-[#fffaf0] p-2 text-[12px]"><p className="font-medium text-ink-900">Webhook secret (shown only now):</p><code className="select-all break-all">{shown}</code></div>}
      <div className="rounded-sm bg-[#fafafa] p-2 text-[12px] text-ink-700">
        <p className="font-medium text-ink-900">In Razorpay, Account &amp; Settings, Webhooks, add a webhook:</p>
        <p className="mt-1">Webhook URL: <code className="select-all break-all">{hook}</code></p>
        <p>Secret: the webhook secret CampusTwin shows when you save the keys.</p>
        <p>Active events: <code>payment.authorized</code>, <code>payment.captured</code>, <code>order.paid</code>, <code>refund.processed</code></p>
        <p className="mt-1">Keys: Account &amp; Settings, API keys, Generate key. Razorpay shows the Key Secret once; paste it here at once.</p>
      </div>
    </div>
  );
}

const NOTICE: Record<string, string> = {
  payu: "Required for PayU: in PayU, Developers, Webhooks, add this address for Successful payments (Payments type). Without it, a payer who closes the page before returning may not be credited automatically.",
  cashfree: "Cashfree is told this address with each payment; nothing to set up.",
  easebuzz: "In Easebuzz, Settings, Webhooks: add this address for transactions.",
  ccavenue: "Nothing to set up: each payment is confirmed with CCAvenue's status service when the payer returns. In CCAvenue, register this website's address against the access code. If a payer closes the page before returning, the office can check the payment again.",
  hdfc: "In the SmartGateway dashboard, Settings, Webhooks: add this address for order events. In test mode the bank's sandbox (hdfcmaster) is used.",
};
// Keys of PayU, Cashfree, Easebuzz, CCAvenue: public fields are shown again; secrets never are.
function HostedKeys({ g, webhookBase, onMsg }: { g: GatewayRow; webhookBase: string; onMsg: (m: { ok: boolean; text: string } | null) => void }) {
  const uid = useId();
  const fields = GATEWAY_FIELDS[g.provider] ?? [];
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.name, f.secret ? "" : g.config?.[f.name] ?? ""])));
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="mt-2 space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">{fields.map((f) => (
        <Field key={f.name} label={f.secret && g.hasKeys ? `${f.label} (saved; enter to replace)` : f.label} htmlFor={`${uid}-${f.name}`} hint={f.hint}>
          <Input required id={`${uid}-${f.name}`} type={f.secret ? "password" : "text"} autoComplete={f.secret ? "new-password" : "off"} spellCheck={false} value={v[f.name] ?? ""} onChange={(e) => setV({ ...v, [f.name]: e.target.value })} />
        </Field>))}</div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="subtle" disabled={pending || fields.some((f) => !(v[f.name] ?? "").trim())} onClick={() => start(async () => { const r = await saveHostedKeys(g.id, v); onMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); if (r.ok) setV(Object.fromEntries(fields.map((f) => [f.name, f.secret ? "" : v[f.name]]))); router.refresh(); })}>Save keys</Button>
        {g.hasKeys && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await testGatewayConnection(g.id); onMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); })}>Test connection</Button>}
      </div>
      <div className="rounded-sm bg-[#fafafa] p-2 text-[12px] text-ink-700">
        <p>Payment notices address: <code className="select-all break-all">{`${webhookBase}/api/payments/webhook/${g.provider}`}</code></p>
        <p>{NOTICE[g.provider]}</p>
      </div>
    </div>
  );
}
