"use client";
// The forms behind "Ask the office" and "Raise a grievance", in the side panel: choose what it is about, then its questions.
// The questions come from the institution (Eternity Desk). Field names are the ones the server actions read; a one-time key makes
// a double click send once.
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Note } from "@/ui/parts";
import { Checkbox, Choices, Icon, StateButton } from "@/ui/kit";

export type AskResult = { ok?: string; error?: string; go?: string; ref?: string; link?: string } | null;
export type AskAction = (prev: AskResult, f: FormData) => Promise<AskResult>;
export type AskField = { key: string; label: string; kind: string; required: boolean; options: string[] | null; help: string | null };
export type AskType = { id: number; name: string; description: string | null; confidential: boolean; fields: AskField[]; anonymous_allowed?: boolean; stage_days?: number };

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Runs a form's action with a fresh one-time key, and goes where the answer leads. */
export function useAsk(action: AskAction, onLink?: (r: { ref?: string; link: string }) => void) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [state, run, busy] = useActionState(action, null);
  // a fresh one-time key after every result; made after hydration so server and browser markup match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => {
    if (state?.link) onLink?.({ ref: state.ref, link: state.link });
    else if (state?.go) router.push(state.go);
    else if (state?.ok) router.refresh();
  }, [state, router]); // eslint-disable-line react-hooks/exhaustive-deps
  return { key, state, run, busy };
}

/** The office fills in the student's or staff member's own number, and files are added later: neither is asked here. */
const asked = (f: AskField) => f.kind !== "student_ref" && f.key !== "employee_id" && f.key !== "employee_code" && f.kind !== "file";

function Question({ f }: { f: AskField }) {
  const id = `ask-${f.key}`;
  if (f.kind === "multiselect") {
    return (
      <Field label={f.required ? <>{f.label}<span className="text-down"> *</span></> : f.label} hint={f.help ?? undefined}>
        <div className="flex flex-col">{(f.options ?? []).map((o) => <Checkbox key={o} name={`m:${f.key}`} value={o} label={o} />)}</div>
      </Field>
    );
  }
  return (
    <Field label={f.label} htmlFor={id} hint={f.help ?? undefined}>
      {f.kind === "longtext" ? <Textarea id={id} name={`f:${f.key}`} required={f.required} rows={3} />
        : f.kind === "select" ? (
          <Select id={id} name={`f:${f.key}`} required={f.required} defaultValue="">
            <option value="" disabled={f.required}>Choose</option>
            {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
          </Select>)
        : <Input id={id} name={`${f.kind === "number" ? "n" : "f"}:${f.key}`} required={f.required} type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} />}
    </Field>
  );
}

/** kids: a parent's children (grievances only). grievance: asks what happened, and allows leaving the name out where the type does. */
export function AskPanel({ types, first, action, grievance, kids, onLink }: {
  types: AskType[]; first: number | null; action: AskAction; grievance?: boolean; kids?: { id: number; name: string }[] | null; onLink?: (r: { ref?: string; link: string }) => void;
}) {
  const [typeId, setTypeId] = useState<number | null>(types.find((t) => t.id === first)?.id ?? (types.length === 1 ? types[0].id : null));
  const type = types.find((t) => t.id === typeId) ?? null;
  const options = types.map((t) => ({ value: String(t.id), label: t.name }));
  if (!types.length) return <p className="text-[14px] text-ink-900">This isn&apos;t available yet. Your office will switch it on.</p>;
  return (
    <div className="space-y-5">
      {types.length > 1 && (
        <Field label="What do you need help with?" htmlFor={types.length > 5 ? "ask-type" : undefined}>
          {types.length > 5 ? (
            <Select id="ask-type" value={typeId ?? ""} onChange={(e) => setTypeId(Number(e.target.value) || null)}>
              <option value="">Choose</option>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          ) : <Choices label="What do you need help with?" options={options} value={typeId ? String(typeId) : ""} onChange={(v) => setTypeId(Number(v[0]))} />}
        </Field>
      )}
      {type && <AskForm key={type.id} type={type} action={action} grievance={grievance} kids={kids ?? null} onLink={onLink} />}
    </div>
  );
}

function AskForm({ type, action, grievance, kids, onLink }: { type: AskType; action: AskAction; grievance?: boolean; kids: { id: number; name: string }[] | null; onLink?: (r: { ref?: string; link: string }) => void }) {
  const { key, state, run, busy } = useAsk(action, onLink);
  const [anon, setAnon] = useState(false);
  const fields = grievance ? type.fields : type.fields.filter(asked);
  return (
    <form action={run} className="space-y-5">
      <input type="hidden" name="type_id" value={type.id} />
      <input type="hidden" name="idem" value={key} />
      {type.description && <p className="text-[14px] text-ink-900 lg:text-[13.5px]">{type.description}</p>}
      {type.confidential && <p className="flex items-start gap-2 text-[14px] text-ink-900 lg:text-[13.5px]"><Icon name="lock" size={18} />Only the committee will see this.</p>}
      {kids && !anon && (kids.length > 1 ? (
        <Field label="Child" htmlFor="ask-child">
          <Select id="ask-child" name="student_id" required defaultValue="">
            <option value="" disabled>Choose</option>
            {kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </Select>
        </Field>
      ) : kids.length === 1 && <p className="text-[14px] text-ink-900">About {kids[0].name}<input type="hidden" name="student_id" value={kids[0].id} /></p>)}
      <Field label="Subject" htmlFor="ask-subject"><Input id="ask-subject" name="subject" required maxLength={200} /></Field>
      {fields.map((f) => <Question key={f.key} f={f} />)}
      <Field label={grievance ? "What happened" : "Details"} htmlFor="ask-desc" hint={grievance ? "You can add photos and documents after you send this." : undefined}>
        <Textarea id="ask-desc" name="description" required={grievance} rows={5} maxLength={8000} />
      </Field>
      {type.anonymous_allowed && (
        <Checkbox name="anonymous" checked={anon} onChange={(e) => setAnon(e.target.checked)} label="Send anonymously" help="We won't share your name or class. You'll get a private link to track it." />
      )}
      {grievance && !!type.stage_days && <p className="text-[14px] text-ink-900 lg:text-[13.5px]">If it is not sorted in {type.stage_days} days, it moves up automatically.</p>}
      <StateButton type="submit" state={busy ? "working" : state?.ok ? "done" : state?.error ? "failed" : "ready"} ready={grievance ? "Send grievance" : "Send request"} working="Sending" done="Sent" disabled={!key} />
      {state?.error && <Note ok={false}>{state.error}</Note>}
    </form>
  );
}

/** More information on something already sent, or opening it again. */
export function ReplyBox({ reqRef, action, label }: { reqRef: string; action: AskAction; label: string }) {
  const { key, state, run, busy } = useAsk(action);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="ref" value={reqRef} />
      <Field label={label} htmlFor="ask-reply"><Textarea id="ask-reply" name="body" rows={3} required maxLength={8000} key={`m${key}`} /></Field>
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Send" working="Sending" done="Sent" />
      {state?.error ? <Note ok={false}>{state.error}</Note> : state?.ok && <Note ok>{state.ok}</Note>}
    </form>
  );
}
