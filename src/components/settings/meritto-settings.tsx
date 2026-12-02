"use client";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { saveMerittoSetup, rotateMeritto, type MerittoSetup } from "@/app/dashboard/settings/meritto/actions";

export type LogRow = { id: number; received_at: string; event: string | null; external_id: string | null; outcome: string; detail: string | null; payload: unknown };

const TARGETS: { key: string; label: string; hints: RegExp }[] = [
  { key: "event", label: "Event name", hints: /^(event|trigger|event_?name)$/i },
  { key: "status", label: "Status or stage", hints: /(stage|status|lead_?stage)/i },
  { key: "lead_id", label: "Meritto lead id", hints: /(lead_?id|^id$|lead_?no|^lead$)/i },
  { key: "application_no", label: "Application or admission number", hints: /(application|admission|enrol).*(no|number|id)|^app_?no/i },
  { key: "child_name", label: "Student name", hints: /(^name$|full_?name|student_?name|candidate|first_?name)/i },
  { key: "dob", label: "Date of birth", hints: /(dob|birth)/i },
  { key: "gender", label: "Gender", hints: /gender|sex/i },
  { key: "phone", label: "Phone", hints: /(phone|mobile|contact)/i },
  { key: "email", label: "Email", hints: /e-?mail/i },
  { key: "guardian_name", label: "Parent or guardian", hints: /(guardian|parent|father|mother)/i },
  { key: "address", label: "Address", hints: /address|city/i },
  { key: "programme", label: "Programme, course or class", hints: /(course|program|class|stream|degree)/i },
  { key: "campus", label: "Campus", hints: /campus|centre|center|branch/i },
  { key: "category", label: "Category", hints: /categor|caste|reservation/i },
  { key: "source", label: "Lead source", hints: /source|medium|campaign/i },
  { key: "fee_amount", label: "Token or admission fee amount", hints: /(fee|amount|token)/i },
  { key: "pay_ref", label: "Payment reference", hints: /(transaction|payment).*(id|ref|no)|txn|receipt/i },
  { key: "pay_date", label: "Payment date", hints: /(payment|paid).*date|paid_?on/i },
];

function flatten(v: unknown, prefix = "", out: string[] = [], depth = 0): string[] {
  if (depth > 5 || v === null) return out;
  if (Array.isArray(v)) { if (v.length) flatten(v[0], prefix ? `${prefix}.0` : "0", out, depth + 1); return out; }
  if (typeof v === "object") { for (const [k, x] of Object.entries(v as object)) flatten(x, prefix ? `${prefix}.${k}` : k, out, depth + 1); return out; }
  if (prefix) out.push(prefix);
  return out;
}

const Msg = ({ m }: { m: { ok: boolean; text: string } | null }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const TABS = ["Connection", "Rules", "Field mapping", "Logs", "Guide"] as const;

export function MerittoSettings({ setup, site, logs }: { setup: MerittoSetup; site: string; logs: LogRow[] }) {
  const inst = useInst();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Connection");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [header, setHeader] = useState(setup.header_name ?? "");
  const [fresh, setFresh] = useState<{ token: string; headerName: string | null; headerValue: string | null } | null>(null);
  const [enabled, setEnabled] = useState(setup.enabled);
  const [events, setEvents] = useState(setup.events.join("\n"));
  const [values, setValues] = useState(setup.confirmed_values.join("\n"));
  const [confEvents, setConfEvents] = useState(setup.confirmed_events.join("\n"));
  const [auto, setAuto] = useState(setup.auto_accept);
  const [mapping, setMapping] = useState<Record<string, string>>(setup.mapping ?? {});
  const [sample, setSample] = useState("");
  const [paths, setPaths] = useState<string[]>([]);

  const save = () => start(async () => {
    const r = await saveMerittoSetup({ enabled, events, values, confEvents, auto, mapping });
    setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); if (r.ok) router.refresh();
  });
  const rotate = () => start(async () => {
    if (setup.has_token && !window.confirm("Make a new link? The old link stops working, so Meritto must be updated.")) return;
    const r = await rotateMeritto(header);
    if (r.ok) { setFresh({ token: r.token, headerName: r.headerName, headerValue: r.headerValue }); setMsg(null); router.refresh(); } else setMsg({ ok: false, text: r.error });
  });
  const readSample = (text: string) => {
    setSample(text);
    try { const p = flatten(JSON.parse(text)); setPaths(p); setMsg(null); }
    catch { setPaths([]); if (text.trim()) setMsg({ ok: false, text: "That is not valid JSON." }); }
  };
  const suggest = () => {
    const next = { ...mapping };
    const used = new Set<string>();
    for (const t of TARGETS) {
      const hit = paths.find((p) => !used.has(p) && t.hints.test(p.split(".").pop() ?? p));
      if (hit) { next[t.key] = hit; used.add(hit); }
    }
    setMapping(next);
  };
  const samples = logs.filter((l) => l.payload).slice(0, 20);
  const url = fresh ? `${site}/api/integrations/meritto/${fresh.token}` : `${site}/api/integrations/meritto/<your link>`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 border-b border-hair">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-[13px] ${tab === t ? "border-b-2 border-gold-700 font-medium text-ink-900" : "text-ink-500"}`}>{t}</button>
        ))}
      </div>

      {tab === "Connection" && (
        <Card>
          <CardHeader title="Endpoint link" />
          <CardBody className="space-y-3">
            <p className="text-[13px] text-ink-700">Paste this link into Meritto as the webhook Request URL (method POST, content type application/json). The link carries a secret, so share it only with whoever configures Meritto.</p>
            {setup.has_token && !fresh && <p className="text-[13px] text-ink-700">A link is active ({setup.token_hint}). For safety it is shown only once, when it is made. Make a new one to see it again.</p>}
            {fresh && (
              <div className="space-y-2 rounded-md border border-hair bg-panel p-3">
                <p className="text-[13px] font-medium text-ink-900">Copy these now. They will not be shown again.</p>
                <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Endpoint URL" />
                {fresh.headerName && fresh.headerValue && (
                  <p className="break-all text-[13px] text-ink-700">Add this request header in Meritto: <b>{fresh.headerName}</b>: <b>{fresh.headerValue}</b></p>
                )}
              </div>
            )}
            <Field label="Extra security header (optional)" hint="Meritto supports a custom header token. Give a header name, such as X-CampusTwin-Key, and a secret value is made for it. Leave empty to use the link alone.">
              <Input value={header} onChange={(e) => setHeader(e.target.value)} placeholder="X-CampusTwin-Key" maxLength={41} />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={rotate} disabled={pending}>{setup.has_token ? "Make a new link" : "Create link"}</Button>
              <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={!setup.has_token} />Accept pushes from Meritto</label>
              <Button variant="subtle" onClick={save} disabled={pending}>Save</Button>
            </div>
            <Msg m={msg} />
          </CardBody>
        </Card>
      )}

      {tab === "Rules" && (
        <Card>
          <CardHeader title="What counts as confirmed" />
          <CardBody className="space-y-3">
            <Field label="Confirmed status or stage values" hint="One per line. A push is imported when its status or stage equals one of these (not case sensitive). Everything else is acknowledged and only logged.">
              <Textarea rows={5} value={values} onChange={(e) => setValues(e.target.value)} />
            </Field>
            <Field label="Events that confirm by themselves" hint="One per line, for example Token Fees or Payment Approved. Leave empty to rely on the status alone.">
              <Textarea rows={3} value={confEvents} onChange={(e) => setConfEvents(e.target.value)} />
            </Field>
            <Field label="Only accept these events (optional)" hint="One per line. Empty accepts every event Meritto sends.">
              <Textarea rows={3} value={events} onChange={(e) => setEvents(e.target.value)} />
            </Field>
            <label className="flex items-start gap-2 text-[14px]"><input type="checkbox" className="mt-1" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
              <span>Add straight to Admissions when the course is recognised and nothing is doubtful. Otherwise the office reviews each one. Students are never created without the office admitting them.</span></label>
            <Button onClick={save} disabled={pending}>Save</Button>
            <Msg m={msg} />
          </CardBody>
        </Card>
      )}

      {tab === "Field mapping" && (
        <Card>
          <CardHeader title="Match Meritto fields to student fields" />
          <CardBody className="space-y-3">
            <p className="text-[13px] text-ink-700">For each student detail, give the name of the field in the JSON that Meritto sends. Use dots for nested fields, such as <code>data.student.name</code>. Paste a sample push to get suggestions.</p>
            <Field label="Sample push (JSON)">
              <Textarea rows={5} value={sample} onChange={(e) => readSample(e.target.value)} placeholder='{"event":"Token Fees","name":"..."}' />
            </Field>
            {samples.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-500">Or use a recent push:
                {samples.slice(0, 5).map((l) => <button key={l.id} className="rounded-sm border border-hair px-2 py-0.5 hover:bg-panel" onClick={() => readSample(JSON.stringify(l.payload))}>{new Date(l.received_at).toLocaleString("en-IN")}</button>)}
              </div>
            )}
            {paths.length > 0 && <Button size="sm" variant="subtle" onClick={suggest}>Suggest a mapping ({paths.length} fields found)</Button>}
            <div className="grid gap-3 sm:grid-cols-2">
              {TARGETS.map((t) => (
                <Field key={t.key} label={t.label}>
                  <Input list="meritto-paths" value={mapping[t.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [t.key]: e.target.value })} maxLength={80} />
                </Field>
              ))}
            </div>
            <datalist id="meritto-paths">{paths.map((p) => <option key={p} value={p} />)}</datalist>
            <Button onClick={save} disabled={pending}>Save mapping</Button>
            <Msg m={msg} />
          </CardBody>
        </Card>
      )}

      {tab === "Logs" && (
        <Card>
          <CardHeader title="Pushes received" action={<span className="text-[12px] text-ink-500">Details are kept 30 days</span>} />
          <CardBody className="p-0">
            {logs.length === 0 ? <p className="p-4 text-[13px] text-ink-500">Nothing yet.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-left text-[13px]">
                <thead><tr className="border-b border-hair text-ink-500"><th className="p-2">When</th><th className="p-2">Result</th><th className="p-2">Event</th><th className="p-2">Lead</th><th className="p-2">Note</th></tr></thead>
                <tbody>{logs.map((l) => (
                  <tr key={l.id} className="border-b border-hair last:border-0">
                    <td className="whitespace-nowrap p-2">{new Date(l.received_at).toLocaleString("en-IN")}</td>
                    <td className={`p-2 font-medium ${l.outcome === "rejected" || l.outcome === "error" ? "text-down" : l.outcome === "ignored" || l.outcome === "config" ? "text-ink-500" : "text-up"}`}>{l.outcome}</td>
                    <td className="p-2">{l.event ?? ""}</td><td className="p-2">{l.external_id ?? ""}</td><td className="p-2">{l.detail ?? ""}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </CardBody>
        </Card>
      )}

      {tab === "Guide" && (
        <Card>
          <CardHeader title="Setting up Meritto" />
          <CardBody className="space-y-2 text-[13px] leading-relaxed text-ink-700">
            <p><b>1.</b> In CampusTwin, open the Connection tab, create the link and copy it (and the header value if you chose a header).</p>
            <p><b>2.</b> In Meritto, open the Webhook module (Data Connect) and add a webhook. Choose the event: Token Fees or Payment Approved, or Application Stage if you want a stage change to trigger it. Method POST, content type application/json.</p>
            <p><b>3.</b> Paste the link as the Request URL. If you set a header, add it under Add request parameters, as a custom header token.</p>
            <p><b>4.</b> Build the JSON body with the token picker, with simple keys, for example <code>{`{"event":"Token Fees","status":"{stage}","lead_id":"{lead id}","name":"{name}","phone":"{mobile}","email":"{email}","course":"{course}","fee_amount":"{amount}"}`}</code>. Use Meritto&apos;s own tokens inside the quotes. Click Validate JSON.</p>
            <p><b>5.</b> Under the response settings choose JSON and mark success when the key <code>status</code> equals <code>success</code>. Every accepted push returns HTTP 200 with <code>{`{"status":"success"}`}</code> (plus counts), including pushes that are ignored because the student is not confirmed. A wrong link or header returns 401 and a temporary fault returns 500, so Meritto retries.</p>
            <p><b>6.</b> Use Test Hit with a confirmed record, then check the Logs tab and the review queue. Match fields in the Field mapping tab if your JSON keys differ.</p>
            <p>Meritto waits up to 10 seconds, and retries failures later. Pushing the same student again updates the same entry; it never creates a second one. Only the {inst === "school" ? "school or college" : "institution"} that owns the link is touched. Meritto has no way for us to pull data, so everything arrives by push.</p>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
