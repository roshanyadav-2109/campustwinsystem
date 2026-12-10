"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "@/components/ui/hover-link";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { SignInHelp } from "@/components/sign-in-help";
import { fixHref } from "@/lib/it-shared";
import { childrenOf, findPeople, runCheck, type CheckResult, type CheckRow, type Person } from "@/app/dashboard/it/actions";
import { raiseHref, SendButton } from "@/components/it/issue-actions";

export type CheckKind = { key: string; label: string; persons: string[]; ref: string | null };
type PersonKind = "student" | "guardian" | "staff";
const PERSON_LABEL: Record<PersonKind, string> = { student: "Student", guardian: "Parent", staff: "Staff" };
const PRODUCTS: [string, string][] = [["hr", "HR"], ["finance", "Finance"], ["desk", "Desk"], ["ops", "Operations"], ["placement", "Placement"], ["alumni", "Alumni"]];
const ticketProduct = (kind: string, ref: Record<string, unknown>) =>
  kind === "product" ? String(ref.product ?? "other") : kind === "certificate" ? "desk" : kind === "fees" ? "finance" : "campustwin";

export function Checker({ kinds, subjects }: { kinds: CheckKind[]; subjects: { id: number; name: string }[] }) {
  const [personKind, setPersonKind] = useState<PersonKind>("student");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Person[]>([]);
  const [person, setPerson] = useState<Person | null>(null);
  const [kids, setKids] = useState<Person[]>([]);
  const [child, setChild] = useState<number | null>(null);
  const [kind, setKind] = useState("");
  const [subject, setSubject] = useState("");
  const [date, setDate] = useState("");
  const [product, setProduct] = useState("hr");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [pending, start] = useTransition();
  const [searching, startSearch] = useTransition();

  const forPerson = kinds.filter((k) => k.persons.includes(personKind));

  // look people up as the name is typed (after a short pause)
  useEffect(() => {
    if (person || q.trim().length < 2) return;
    const t = setTimeout(() => startSearch(async () => { const r = await findPeople(personKind, q); setFound(r.ok ? r.rows : []); }), 300);
    return () => clearTimeout(t);
  }, [q, personKind, person]);

  const pick = (p: Person) => {
    setPerson(p); setFound([]); setResult(null); setChild(null); setKids([]);
    if (personKind === "guardian") startSearch(async () => { const k = await childrenOf(p.id); setKids(k); if (k.length === 1) setChild(k[0].id); });
  };
  const reset = () => { setPerson(null); setQ(""); setFound([]); setResult(null); setKids([]); setChild(null); };

  const ref = (): Record<string, unknown> => {
    const r: Record<string, unknown> = {};
    if (personKind === "guardian" && child) r.student_id = child;
    if ((kind === "marks" || kind === "attendance") && subject) r.subject_id = Number(subject);
    if (kind === "attendance" && date) r.date = date;
    if (kind === "product") r.product = product;
    return r;
  };
  const ready = !!person && !!kind && (personKind !== "guardian" || !!child) && (kind !== "attendance" || !!date) && (kind !== "marks" || !!subject);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
        <Field label="Who" htmlFor="ck-who">
          <Select id="ck-who" required value={personKind} onChange={(e) => { setPersonKind(e.target.value as PersonKind); setKind(""); reset(); }}>
            {(["student", "guardian", "staff"] as PersonKind[]).map((k) => <option key={k} value={k}>{PERSON_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Name or admission number" htmlFor="ck-q">
          {person ? (
            <div className="flex h-8 items-center justify-between rounded-[6px] border border-[#d6d9d8] bg-[#f4f5f5] px-2.5 text-[14px]">
              <span className="truncate">{person.name}{person.sub ? `, ${person.sub}` : ""}</span>
              <button type="button" onClick={reset} className="text-[12.5px] text-[#2a5ee0] hover:underline">Change</button>
            </div>
          ) : (
            <div className="relative">
              <Input id="ck-q" required value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 letters" autoComplete="off" />
              {(found.length > 0 || searching) && (
                <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-[6px] border border-hair bg-white shadow-sm">
                  {searching && !found.length && <li className="px-3 py-2 text-[13px] text-ink-500">Looking</li>}
                  {found.map((p) => (
                    <li key={p.id}><button type="button" onClick={() => pick(p)} className="w-full px-3 py-2 text-left text-[13.5px] hover:bg-[#F5F9FE]">
                      {p.name}<span className="ml-2 text-[12px] text-ink-500">{p.sub}</span></button></li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Field>
      </div>

      {personKind === "guardian" && person && (
        <Field label="Which child" htmlFor="ck-child">
          <Select id="ck-child" required value={child ?? ""} onChange={(e) => setChild(Number(e.target.value) || null)}>
            <option value="" disabled>{kids.length ? "Choose" : "No children linked"}</option>
            {kids.map((k) => <option key={k.id} value={k.id}>{k.name}{k.sub ? `, ${k.sub}` : ""}</option>)}
          </Select>
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="What they can't see" htmlFor="ck-kind">
          <Select id="ck-kind" required value={kind} onChange={(e) => { setKind(e.target.value); setResult(null); }}>
            <option value="" disabled>Choose</option>
            {forPerson.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </Select>
        </Field>
        {(kind === "marks" || kind === "attendance") && (
          <Field label={kind === "marks" ? "Subject" : "Subject (optional)"} htmlFor="ck-sub">
            <Select id="ck-sub" required={kind === "marks"} value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">{kind === "marks" ? "Choose" : "Whole day"}</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        )}
        {kind === "attendance" && (
          <Field label="Date" htmlFor="ck-date">
            <Input id="ck-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}
        {kind === "product" && (
          <Field label="Product" htmlFor="ck-prod">
            <Select id="ck-prod" required value={product} onChange={(e) => setProduct(e.target.value)}>
              {PRODUCTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
        )}
      </div>

      <Button type="button" disabled={!ready || pending}
        onClick={() => start(async () => { setResult(await runCheck(kind, personKind, person!.id, ref())); })}>
        {pending ? "Checking" : "Check"}
      </Button>

      {result && !result.ok && <p role="alert" className="text-[13.5px] text-down">{result.error}</p>}
      {result && result.ok && person && (
        <Answer result={result} personKind={personKind} person={person} kind={kind} refs={ref()} />
      )}
    </div>
  );
}

function Answer({ result, personKind, person, kind, refs }: { result: Extract<CheckResult, { ok: true }>; personKind: PersonKind; person: Person; kind: string; refs: Record<string, unknown> }) {
  const blocked = result.checks.filter((c) => c.ok === false).length;
  return (
    <div className="rounded-[6px] border border-hair">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hair px-4 py-3">
        <p className="text-[14px] font-semibold text-ink-900">{result.thing}, {result.person}</p>
        <p className={blocked ? "text-[13px] font-medium text-down" : "text-[13px] font-medium text-up"}>
          {blocked ? (blocked === 1 ? "1 thing stops it" : `${blocked} things stop it`) : "Nothing stops it"}
        </p>
      </div>
      <ul className="divide-y divide-hair">
        {result.checks.map((c) => <Reason key={c.key} c={c} personKind={personKind} person={person} kind={kind} refs={refs} thing={result.thing} />)}
      </ul>
    </div>
  );
}

function Reason({ c, personKind, person, kind, refs, thing }: { c: CheckRow; personKind: PersonKind; person: Person; kind: string; refs: Record<string, unknown>; thing: string }) {
  const mark = c.ok === true ? { t: "OK", cls: "text-up" } : c.ok === false ? { t: "Stops it", cls: "text-down" } : { t: "Note", cls: "text-ink-500" };
  const a = c.action;
  const area = a?.area ?? null;
  const href = a?.kind === "fix" && area !== "sign_in_help" ? fixHref(area, personKind, personKind === "student" ? person.id : undefined) : null;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 gap-3">
        <span className={`w-16 shrink-0 text-[12.5px] font-medium ${mark.cls}`}>{mark.t}</span>
        <div className="min-w-0">
          <p className="text-[14px] text-ink-900">{c.label}</p>
          {c.why && <p className="text-[12.5px] text-ink-500">{c.why}</p>}
        </div>
      </div>
      {c.ok === false && a && (
        <div className="flex flex-wrap items-center gap-2">
          {a.kind === "fix" && area === "sign_in_help" && <SignInHelp kind={personKind} id={person.id} name={person.name} compact />}
          {href && (href.startsWith("http")
            ? <a href={href} className="rounded-sm border border-hair px-3 py-1.5 text-[13px] font-medium text-ink-900 hover:bg-[#F5F9FE]">Fix</a>
            : <Link href={href} className="rounded-sm border border-hair px-3 py-1.5 text-[13px] font-medium text-ink-900 hover:bg-[#F5F9FE]">Fix</Link>)}
          {a.kind === "send" && a.owner && <SendButton owner={a.owner} title={`${thing} of ${person.name}: ${c.label}`} reason={c.why ?? ""} />}
          <Link href={raiseHref(`${thing} of ${person.name}: ${c.label}`, ticketProduct(kind, refs), { check: kind, person: { kind: personKind, id: person.id }, ref: refs, reason: { label: c.label, why: c.why } })}
            className="text-[13px] text-[#2a5ee0] hover:underline">Raise to Eternity</Link>
        </div>
      )}
    </li>
  );
}

