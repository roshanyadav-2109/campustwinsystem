"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { GrievanceResult } from "@/app/dashboard/grievances/actions";

// Raise a grievance (0905). The type's own questions come from Eternity Desk; the student's ID and class are added by the
// database for a named grievance and never for one filed without a name. A one-time key makes a double click send once.
type Act = (prev: GrievanceResult, f: FormData) => Promise<GrievanceResult>;
export type GrvField = { key: string; label: string; kind: string; required: boolean; options: string[] | null; help: string | null };
export type GrvType = { id: number; name: string; description: string | null; confidential: boolean; anonymous_allowed: boolean; stage_days: number; fields: GrvField[] };
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function useAct(action: Act) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [state, run, busy] = useActionState(action, null);
  // a fresh one-time key after every result; made after hydration so server and browser markup match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => { if (state?.go) router.push(state.go); else if (state?.ok && !state.link) router.refresh(); }, [state, router]);
  return { key, state, run, busy };
}

function Msg({ state }: { state: GrievanceResult }) {
  if (!state) return null;
  return state.error ? <p role="alert" className="text-[13px] text-down">{state.error}</p> : state.ok && !state.link ? <p role="status" className="text-[13px] text-up">{state.ok}</p> : null;
}

/** Shown once after a grievance filed without a name: the only way to follow it. */
function PrivateLink({ refNo, link }: { refNo?: string; link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="space-y-2 rounded-[8px] border border-hair p-4">
      <p className="text-[14px] font-medium text-ink-900">Sent without your name{refNo ? `. Reference ${refNo}` : ""}.</p>
      <p className="text-[13px] text-ink-700">This private link is the only way to follow it, reply, or add photos and documents. It is shown only now and is not saved in your account.</p>
      <p className="break-all rounded-[6px] border border-hair bg-panel px-2.5 py-2 font-mono text-[12.5px] text-ink-900">{link}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? "Copied" : "Copy link"}</Button>
        <a href={link} target="_blank" rel="noreferrer noopener" className="text-[13px] text-[#2a5ee0] hover:underline">Open it</a>
      </div>
      <p className="text-[12px] text-ink-500">Anyone with this link can read the case. Keep it to yourself.</p>
    </div>
  );
}

export function GrievanceForm({ type, kids, action }: { type: GrvType; kids: { id: number; name: string }[] | null; action: Act }) {
  const { key, state, run, busy } = useAct(action);
  const [anon, setAnon] = useState(false);
  if (state?.link) return <PrivateLink refNo={state.ref} link={state.link} />;
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="type_id" value={type.id} />
      <input type="hidden" name="idem" value={key} />
      {type.description && <p className="text-[13px] text-ink-500">{type.description}</p>}
      {type.confidential && <p className="text-[13px] text-ink-500">Only the committee that handles this sees it. Nobody else at the institution can open it.</p>}
      {kids && !anon && (kids.length > 1 ? (
        <Field label="Which child" htmlFor="gv-child">
          <Select id="gv-child" name="student_id" required defaultValue="">
            <option value="" disabled>Choose</option>
            {kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </Select>
        </Field>
      ) : kids.length === 1 ? <p className="text-[13px] text-ink-500">About {kids[0].name}<input type="hidden" name="student_id" value={kids[0].id} /></p> : null)}
      <Field label="Subject" htmlFor="gv-subject"><Input id="gv-subject" name="subject" required maxLength={200} /></Field>
      {type.fields.map((f) => (
        <Field key={f.key} label={`${f.label}${f.required ? "" : " (optional)"}`} htmlFor={`gv-${f.key}`} hint={f.help ?? undefined}>
          {f.kind === "longtext" ? <Textarea id={`gv-${f.key}`} name={`f:${f.key}`} required={f.required} rows={3} />
            : f.kind === "select" ? (
              <Select id={`gv-${f.key}`} name={`f:${f.key}`} required={f.required} defaultValue="">
                <option value="" disabled={f.required}>Choose</option>
                {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>)
            : f.kind === "multiselect" ? (
              <span className="flex flex-wrap gap-3">{(f.options ?? []).map((o) => <label key={o} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name={`m:${f.key}`} value={o} />{o}</label>)}</span>)
            : <Input id={`gv-${f.key}`} name={`${f.kind === "number" ? "n" : "f"}:${f.key}`} required={f.required} type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} />}
        </Field>
      ))}
      <Field label="What happened" htmlFor="gv-desc"><Textarea id="gv-desc" name="description" required rows={6} maxLength={8000} /></Field>
      {type.anonymous_allowed && (
        <label className="flex items-start gap-2 text-[13.5px] text-ink-900">
          <input type="checkbox" name="anonymous" className="mt-0.5" checked={anon} onChange={(e) => setAnon(e.target.checked)} />
          <span>File anonymously<span className="block text-[12.5px] text-ink-500">Your name, class and login are not sent. You get a private link to follow it instead.</span></span>
        </label>
      )}
      <p className="text-[12.5px] text-ink-500">
        {anon ? "You can add photos or documents from the private link after sending." : "Your ID and class are added from your record. You can add photos or documents from the grievance page after sending."}
        {` If it is not sorted in ${type.stage_days} days, it moves up automatically.`}
      </p>
      <Button type="submit" disabled={busy || !key}>{busy ? "Sending…" : "Send grievance"}</Button>
      <Msg state={state} />
    </form>
  );
}

export function GrievanceReplyForm({ reqRef, action }: { reqRef: string; action: Act }) {
  const { key, state, run, busy } = useAct(action);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="ref" value={reqRef} />
      <Textarea name="body" rows={4} required maxLength={8000} aria-label="Message" key={`m${key}`} />
      <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
      <Msg state={state} />
    </form>
  );
}
