"use client";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { useId, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { saveChannel, saveChannelKeys, sendTestMessage, type Channel, type Provider } from "@/app/dashboard/settings/messages/actions";

export type ChannelState = {
  channel: Channel; provider: Provider; hasKeys: boolean; dailyLimit: number | null;
  config: { region?: string; from?: string; url?: string; method?: string; body?: string; headers?: Record<string, string>; content_type?: string;
    sender?: string; route?: string; pe_id?: string; account_sid?: string; phone_number_id?: string; language?: string; graph_version?: string };
};

const TITLE: Record<Channel, string> = { email: "Email", sms: "SMS", whatsapp: "WhatsApp" };
const PROVIDERS: Record<Channel, { value: Provider; label: string }[]> = {
  email: [
    { value: "off", label: "Off" },
    { value: "log", label: "Test mode (record only, nothing is sent)" },
    { value: "ses", label: "Amazon SES" },
  ],
  sms: [
    { value: "off", label: "Off" },
    { value: "log", label: "Test mode (record only, nothing is sent)" },
    { value: "msg91", label: "MSG91 (India, DLT templates)" },
    { value: "twilio", label: "Twilio" },
    { value: "http", label: "Your SMS provider (any provider with a web address)" },
  ],
  whatsapp: [
    { value: "off", label: "Off" },
    { value: "log", label: "Test mode (record only, nothing is sent)" },
    { value: "meta_wa", label: "WhatsApp Cloud API (Meta)" },
    { value: "twilio", label: "Twilio WhatsApp" },
    { value: "http", label: "Your WhatsApp provider (any provider with a web address)" },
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

function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p>;
}

function ChannelCard({ state }: { state: ChannelState }) {
  const inst = useInst();
  const uid = useId();
  const c = state.channel;
  const [provider, setProvider] = useState<Provider>(state.provider);
  const [region, setRegion] = useState(state.config.region ?? "ap-south-1");
  const [from, setFrom] = useState(state.config.from ?? "");
  const [url, setUrl] = useState(state.config.url ?? "");
  const [method, setMethod] = useState(state.config.method ?? "POST");
  const [headers, setHeaders] = useState(state.config.headers && Object.keys(state.config.headers).length ? JSON.stringify(state.config.headers) : "");
  const [body, setBody] = useState(state.config.body ?? '{"to": "{to}", "message": "{text}", "template_id": "{template_id}"}');
  const [contentType, setContentType] = useState<"json" | "form">(state.config.content_type === "form" ? "form" : "json");
  const [dailyLimit, setDailyLimit] = useState(state.dailyLimit == null ? "" : String(state.dailyLimit));
  const [sender, setSender] = useState(state.config.sender ?? "");
  const [route, setRoute] = useState(state.config.route ?? "4");
  const [peId, setPeId] = useState(state.config.pe_id ?? "");
  const [accountSid, setAccountSid] = useState(state.config.account_sid ?? "");
  const [twilioFrom, setTwilioFrom] = useState(state.provider === "twilio" ? state.config.from ?? "" : "");
  const [phoneNumberId, setPhoneNumberId] = useState(state.config.phone_number_id ?? "");
  const [language, setLanguage] = useState(state.config.language ?? "en");
  const [graphVersion, setGraphVersion] = useState(state.config.graph_version ?? "");
  const [keys, setKeys] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const needsKeys = provider === "ses" || provider === "http" || provider === "msg91" || provider === "twilio" || provider === "meta_wa";

  return (
    <Card>
      <CardHeader title={TITLE[c]} action={<span className="text-[12px] text-ink-500">{state.provider === "off" ? "Off" : state.provider === "log" ? "Test mode" : "On"}</span>} />
      <CardBody className="space-y-3">
        <Field label="How messages go out" htmlFor={`${uid}-p`}>
          <Select id={`${uid}-p`} aria-label={`${TITLE[c]} provider`} value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
            {PROVIDERS[c].map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </Field>
        {provider === "ses" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="SES region" htmlFor={`${uid}-r`} hint="For example ap-south-1 (Mumbai).">
              <Input id={`${uid}-r`} required value={region} onChange={(e) => setRegion(e.target.value)} />
            </Field>
            <Field label="Send from" htmlFor={`${uid}-f`} hint="An address verified in your SES account.">
              <Input id={`${uid}-f`} required value={from} placeholder="office@yourschool.in" onChange={(e) => setFrom(e.target.value)} />
            </Field>
          </div>
        )}
        {provider === "http" && (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-700">
              Copy these from your provider&apos;s instructions. In the address, headers and body you can use{" "}
              <code>{"{to}"}</code>, <code>{"{text}"}</code>, <code>{"{template_id}"}</code> and any name from your keys, such as <code>{"{api_key}"}</code>.
            </p>
            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <Field label="Provider address" htmlFor={`${uid}-u`}>
                <Input id={`${uid}-u`} required value={url} placeholder="https://api.provider.com/send" onChange={(e) => setUrl(e.target.value)} />
              </Field>
              <Field label="Method" htmlFor={`${uid}-m`}>
                <Select id={`${uid}-m`} value={method} onChange={(e) => setMethod(e.target.value)}><option>POST</option><option>GET</option></Select>
              </Field>
            </div>
            <Field label="Headers (optional)" htmlFor={`${uid}-h`} hint='For example {"Authorization": "Bearer {api_key}"}'>
              <Input id={`${uid}-h`} value={headers} onChange={(e) => setHeaders(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
              <Field label="Body" htmlFor={`${uid}-b`}>
                <Textarea id={`${uid}-b`} rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
              </Field>
              <Field label="Body format" htmlFor={`${uid}-t`}>
                <Select id={`${uid}-t`} value={contentType} onChange={(e) => setContentType(e.target.value as "json" | "form")}>
                  <option value="json">JSON</option><option value="form">Form fields</option>
                </Select>
              </Field>
            </div>
          </div>
        )}
        {provider === "msg91" && (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-700">Each message needs its DLT template id: enter it with the wording below (Wording, template id). The text must match the DLT template.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Sender id (DLT header)" htmlFor={`${uid}-sn`} hint={`6 letters, for example ${inst.toUpperCase()}.`}><Input id={`${uid}-sn`} required value={sender} onChange={(e) => setSender(e.target.value)} /></Field>
              <Field label="Route" htmlFor={`${uid}-rt`} hint="4 is transactional."><Input id={`${uid}-rt`} inputMode="numeric" value={route} onChange={(e) => setRoute(e.target.value)} /></Field>
              <Field label="DLT entity id (optional)" htmlFor={`${uid}-pe`} hint="Your principal entity id on DLT."><Input id={`${uid}-pe`} inputMode="numeric" value={peId} onChange={(e) => setPeId(e.target.value)} /></Field>
            </div>
          </div>
        )}
        {provider === "twilio" && (
          <div className="space-y-3">
            {c === "whatsapp" && <p className="text-[13px] text-ink-700">For messages people did not ask for, WhatsApp needs an approved template: create a Content template whose text has one variable {"{{1}}"} and enter its id (HX...) as the message&apos;s template id. Without one, a message reaches only people who wrote to you in the last 24 hours.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Account SID" htmlFor={`${uid}-as`} hint="Twilio console, Account info (AC...)."><Input id={`${uid}-as`} required value={accountSid} onChange={(e) => setAccountSid(e.target.value)} /></Field>
              <Field label="Send from" htmlFor={`${uid}-tf`} hint="Your Twilio number with the country code (+1...), or a Messaging Service id (MG...)."><Input id={`${uid}-tf`} required value={twilioFrom} onChange={(e) => setTwilioFrom(e.target.value)} /></Field>
            </div>
          </div>
        )}
        {provider === "meta_wa" && (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-700">For messages people did not ask for, WhatsApp needs an approved template: create a Utility template whose body has one variable {"{{1}}"} and enter its name as the message&apos;s template id. Without one, a message reaches only people who wrote to you in the last 24 hours.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Phone number id" htmlFor={`${uid}-pn`} hint="WhatsApp Manager, API setup."><Input id={`${uid}-pn`} required inputMode="numeric" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} /></Field>
              <Field label="Template language" htmlFor={`${uid}-lg`} hint="For example en, en_US or hi."><Input id={`${uid}-lg`} value={language} onChange={(e) => setLanguage(e.target.value)} /></Field>
              <Field label="Graph API version (optional)" htmlFor={`${uid}-gv`} hint="For example v27.0."><Input id={`${uid}-gv`} value={graphVersion} onChange={(e) => setGraphVersion(e.target.value)} /></Field>
            </div>
          </div>
        )}
        {provider !== "off" && (
          <Field label="Daily limit (optional)" htmlFor={`${uid}-l`} hint="Most messages this channel may send in a day. Empty means no limit.">
            <Input id={`${uid}-l`} inputMode="numeric" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
          </Field>
        )}
        <Button disabled={pending} onClick={() => start(async () => {
          const r = await saveChannel({ channel: c, provider, region, from, url, method, headers, body, contentType, dailyLimit, sender, route, peId, accountSid, twilioFrom, phoneNumberId, language, graphVersion });
          setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
        })}>{pending ? "Saving…" : `Save ${TITLE[c]}`}</Button>
        <Msg m={msg} />

        {needsKeys && (
          <div className="space-y-2 border-t border-hair pt-3">
            <Field label={state.hasKeys ? "Keys (saved; enter new ones to replace them)" : "Keys"} htmlFor={`${uid}-k`} hint={`Stored securely and never shown again. Format: ${PROVIDER_KEY_HINT[provider] ?? KEY_HINT[c]}`}>
              <Textarea required id={`${uid}-k`} rows={2} value={keys} autoComplete="off" spellCheck={false} onChange={(e) => setKeys(e.target.value)} />
            </Field>
            <Button variant="subtle" disabled={pending || !keys.trim()} onClick={() => start(async () => {
              const r = await saveChannelKeys(c, keys);
              setKeyMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
              if (r.ok) setKeys("");
            })}>Save keys</Button>
            <Msg m={keyMsg} />
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function MessageChannels({ channels, canEdit }: { channels: ChannelState[]; canEdit: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!canEdit) return null;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-3">
        {channels.map((s) => <ChannelCard key={s.channel} state={s} />)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="subtle" disabled={pending} onClick={() => start(async () => {
          const r = await sendTestMessage();
          setMsg(r.ok ? { ok: true, text: r.message ?? "Sent." } : { ok: false, text: r.error });
        })}>Send a test message to me</Button>
        <Msg m={msg} />
      </div>
    </div>
  );
}
