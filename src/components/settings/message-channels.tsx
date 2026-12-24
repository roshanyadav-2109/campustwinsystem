"use client";
// The ways a message can leave: email, SMS and WhatsApp, each with who sends it and its keys at the side. A saved key is never shown again.
import { useState } from "react";
import { useInst } from "@/i18n/provider";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Records } from "@/components/student/record-list";
import { State, type useAct } from "@/components/student/records";
import { PanelForm } from "./kit";
import { saveChannel, saveChannelKeys, type Channel, type Provider } from "@/app/dashboard/settings/messages/actions";

export type ChannelState = {
  channel: Channel; provider: Provider; hasKeys: boolean; dailyLimit: number | null;
  config: { region?: string; from?: string; url?: string; method?: string; body?: string; headers?: Record<string, string>; content_type?: string;
    sender?: string; route?: string; pe_id?: string; account_sid?: string; phone_number_id?: string; language?: string; graph_version?: string };
};

type Act = ReturnType<typeof useAct>;
const TITLE: Record<Channel, string> = { email: "Email", sms: "SMS", whatsapp: "WhatsApp" };
const PROVIDERS: Record<Channel, { value: Provider; label: string }[]> = {
  email: [
    { value: "off", label: "Off" },
    { value: "log", label: "Trial, nothing is really sent" },
    { value: "ses", label: "Amazon SES" },
  ],
  sms: [
    { value: "off", label: "Off" },
    { value: "log", label: "Trial, nothing is really sent" },
    { value: "msg91", label: "MSG91" },
    { value: "twilio", label: "Twilio" },
    { value: "http", label: "Another SMS company" },
  ],
  whatsapp: [
    { value: "off", label: "Off" },
    { value: "log", label: "Trial, nothing is really sent" },
    { value: "meta_wa", label: "WhatsApp Cloud API (Meta)" },
    { value: "twilio", label: "Twilio WhatsApp" },
    { value: "http", label: "Another WhatsApp company" },
  ],
};
const KEY_HINT: Record<Channel, string> = {
  email: '{"accessKeyId": "...", "secretAccessKey": "..."}',
  sms: '{"api_key": "..."}',
  whatsapp: '{"token": "..."}',
};

const PROVIDER_KEY_HINT: Partial<Record<Provider, string>> = {
  msg91: '{"authkey": "..."}',
  twilio: '{"auth_token": "..."}',
  meta_wa: '{"token": "..."}',
};

const NEEDS_KEYS: Provider[] = ["ses", "http", "msg91", "twilio", "meta_wa"];

export function MessageChannels({ channels, act }: { channels: ChannelState[]; act: Act }) {
  const by = (c: ChannelState) => PROVIDERS[c.channel].find((p) => p.value === c.provider)?.label ?? c.provider;
  return (
    <Records label="Ways to send" onOpen={() => act.setProblem(null)}
      columns={[{ label: "Way", width: "24%" }, { label: "Sent by" }, { label: "Keys" }, { label: "Most in a day", align: "right" }, { label: "On", align: "center" }]}
      rows={channels.map((c) => ({
        id: c.channel, name: TITLE[c.channel],
        cells: [TITLE[c.channel], c.provider === "off" ? "" : by(c), !NEEDS_KEYS.includes(c.provider) ? "" : c.hasKeys ? "Saved" : <State key="k" kind="act" word="Not saved yet" />, c.provider === "off" ? "" : c.dailyLimit ?? "No limit", c.provider === "off" ? "Off" : c.provider === "log" ? "Trial" : <State key="o" kind="ok" word="On" />],
        body: <ChannelForm state={c} act={act} />,
      }))} />
  );
}

function ChannelForm({ state, act }: { state: ChannelState; act: Act }) {
  const inst = useInst();
  const c = state.channel, k = state.config;
  const [f, setF] = useState({
    provider: state.provider, region: k.region ?? "ap-south-1", from: k.from ?? "", url: k.url ?? "", method: k.method ?? "POST",
    headers: k.headers && Object.keys(k.headers).length ? JSON.stringify(k.headers) : "", body: k.body ?? '{"to": "{to}", "message": "{text}", "template_id": "{template_id}"}',
    contentType: (k.content_type === "form" ? "form" : "json") as "json" | "form", dailyLimit: state.dailyLimit == null ? "" : String(state.dailyLimit),
    sender: k.sender ?? "", route: k.route ?? "4", peId: k.pe_id ?? "", accountSid: k.account_sid ?? "", twilioFrom: state.provider === "twilio" ? k.from ?? "" : "",
    phoneNumberId: k.phone_number_id ?? "", language: k.language ?? "en", graphVersion: k.graph_version ?? "",
  });
  const p = f.provider;
  type Text = Exclude<keyof typeof f, "provider" | "contentType">;
  const text = (key: Text, label: string, hint?: string, more: { required?: boolean; number?: boolean; placeholder?: string } = {}) => (
    <Field label={label} htmlFor={`ch-${key}`} hint={hint}><Input id={`ch-${key}`} required={more.required} inputMode={more.number ? "numeric" : undefined} placeholder={more.placeholder} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></Field>
  );
  const template = "WhatsApp lets you write first only with a text it has approved. Without one, a message reaches only people who wrote to you in the last 24 hours.";
  return (
    <div className="space-y-9">
      <PanelForm act={act} save="Save" onSave={() => act.run(() => saveChannel({ channel: c, ...f }), undefined, `${TITLE[c]} saved`)}>
        <Field label="Sent by" htmlFor="ch-provider"><Select id="ch-provider" value={p} onChange={(e) => setF({ ...f, provider: e.target.value as Provider })}>{PROVIDERS[c].map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</Select></Field>
        {p === "ses" && <>{text("from", "Send from", "An address you have confirmed with Amazon SES.", { required: true, placeholder: "office@yourschool.in" })}{text("region", "SES region", "ap-south-1 is Mumbai.", { required: true })}</>}
        {p === "msg91" && (
          <>
            {text("sender", "Sender name", `Your 6-letter DLT header, such as ${inst.toUpperCase().slice(0, 6)}.`, { required: true })}
            <div className="grid grid-cols-2 items-start gap-3">{text("route", "Route", "4 is the usual one.", { number: true })}{text("peId", "DLT entity ID", undefined, { number: true })}</div>
            <p>Each SMS also needs its DLT template ID. Enter it with the wording, under What goes where.</p>
          </>
        )}
        {p === "twilio" && (
          <>
            {text("accountSid", "Account SID", "In the Twilio console, under Account info. It starts with AC.", { required: true })}
            {text("twilioFrom", "Send from", "Your Twilio number with the country code, or a Messaging Service ID that starts with MG.", { required: true })}
            {c === "whatsapp" && <p>{template} Make a Content template whose text has one variable {"{{1}}"}, and enter its ID (HX...) with the wording.</p>}
          </>
        )}
        {p === "meta_wa" && (
          <>
            {text("phoneNumberId", "Phone number ID", "In WhatsApp Manager, under API setup.", { required: true, number: true })}
            <div className="grid grid-cols-2 items-start gap-3">{text("language", "Language of the texts", "Such as en, en_US or hi.")}{text("graphVersion", "Graph API version", "Such as v27.0.")}</div>
            <p>{template} Make a Utility template whose body has one variable {"{{1}}"}, and enter its name with the wording.</p>
          </>
        )}
        {p === "http" && (
          <>
            <p>Copy these from the company&apos;s instructions. You can use {"{to}"}, {"{text}"}, {"{template_id}"} and any name from your keys, such as {"{api_key}"}.</p>
            {text("url", "Web address", undefined, { required: true, placeholder: "https://api.provider.com/send" })}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Method" htmlFor="ch-method"><Select id="ch-method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option>POST</option><option>GET</option></Select></Field>
              <Field label="Body format" htmlFor="ch-type"><Select id="ch-type" value={f.contentType} onChange={(e) => setF({ ...f, contentType: e.target.value as "json" | "form" })}><option value="json">JSON</option><option value="form">Form fields</option></Select></Field>
            </div>
            {text("headers", "Headers", 'Such as {"Authorization": "Bearer {api_key}"}')}
            <Field label="Body" htmlFor="ch-body"><Textarea id="ch-body" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          </>
        )}
        {p !== "off" && text("dailyLimit", "Most messages in a day", "Leave empty for no limit.", { number: true })}
      </PanelForm>
      {NEEDS_KEYS.includes(p) && <Keys channel={c} provider={p} saved={state.hasKeys} act={act} />}
    </div>
  );
}

function Keys({ channel, provider, saved, act }: { channel: Channel; provider: Provider; saved: boolean; act: Act }) {
  const [keys, setKeys] = useState("");
  return (
    <section>
      <h3 className="t-h2 mb-2 text-ink-900">Keys</h3>
      <PanelForm act={act} save="Save the keys" ready={!!keys.trim()} onSave={() => act.run(() => saveChannelKeys(channel, keys), () => setKeys(""), "Keys saved")}>
        <p>{saved ? "Keys are saved. Enter new ones only to replace them. A saved key is never shown again." : "Keys are kept safely and are never shown again."}</p>
        <Field label="Keys" htmlFor="ch-keys" hint={`Written as ${PROVIDER_KEY_HINT[provider] ?? KEY_HINT[channel]}`}><Textarea id="ch-keys" required rows={3} value={keys} autoComplete="off" spellCheck={false} onChange={(e) => setKeys(e.target.value)} /></Field>
      </PanelForm>
    </section>
  );
}
