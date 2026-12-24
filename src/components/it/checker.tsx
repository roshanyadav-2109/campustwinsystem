"use client";
// "Why can't they see it": who, and what they cannot see; then every reason, with those that stop it first.
import { useEffect, useState, useTransition } from "react";
import { Btn } from "@/ui/parts";
import { Choices, StateButton } from "@/ui/kit";
import { Field, Input, Select } from "@/components/ui/field";
import { PanelButton } from "@/components/student/record-list";
import { Line, State } from "@/components/student/records";
import { FormGroup, Whole } from "@/components/settings/kit";
import { SignInTools } from "@/components/settings/sign-in-tools";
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
    <div>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !pending) start(async () => { setResult(await runCheck(kind, personKind, person!.id, ref())); }); }}>
        <FormGroup title="Who">
          <Whole><Choices label="Who" required value={personKind} onChange={([v]) => { setPersonKind(v as PersonKind); setKind(""); reset(); }} options={(["student", "guardian", "staff"] as PersonKind[]).map((k) => ({ value: k, label: PERSON_LABEL[k] }))} /></Whole>
          <Field label={personKind === "student" ? "Name or admission number" : "Name"} htmlFor="ck-q">
            {person ? (
              <div className="flex min-h-10 items-center gap-3 rounded-[8px] bg-panel pl-3.5 pr-1.5"><span className="min-w-0 flex-1 truncate">{person.name}{person.sub ? `, ${person.sub}` : ""}</span><Btn kind="quiet" size={28} onClick={reset}>Change</Btn></div>
            ) : (
              <>
                <Input id="ck-q" required value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setFound([]); }} placeholder="At least 2 letters" autoComplete="off" />
                {(found.length > 0 || searching) && (
                  <ul className="mt-2 max-h-64 overflow-auto rounded-[8px] bg-panel p-1.5" aria-label="People found">
                    {searching && !found.length && <li className="px-3 py-2">Looking</li>}
                    {found.map((p) => <li key={p.id}><button type="button" onClick={() => pick(p)} className="flex w-full items-baseline gap-3 rounded-[6px] px-3 py-2 text-left hover:bg-[var(--k-sec2)]"><span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span><span className="shrink-0">{p.sub}</span></button></li>)}
                  </ul>
                )}
              </>
            )}
          </Field>
          {personKind === "guardian" && person && (
            <Field label="Which child" htmlFor="ck-child">
              <Select id="ck-child" required value={child ?? ""} onChange={(e) => setChild(Number(e.target.value) || null)}><option value="" disabled>{kids.length ? "Choose" : "No children linked"}</option>{kids.map((k) => <option key={k.id} value={k.id}>{k.name}{k.sub ? `, ${k.sub}` : ""}</option>)}</Select>
            </Field>
          )}
        </FormGroup>
        <FormGroup title="What they cannot see">
          <Field label="What" htmlFor="ck-kind"><Select id="ck-kind" required value={kind} onChange={(e) => { setKind(e.target.value); setResult(null); }}><option value="" disabled>Choose</option>{forPerson.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select></Field>
          {(kind === "marks" || kind === "attendance") && (
            <Field label="Subject" htmlFor="ck-sub"><Select id="ck-sub" required={kind === "marks"} value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">{kind === "marks" ? "Choose" : "Whole day"}</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          )}
          {kind === "attendance" && <Field label="Date" htmlFor="ck-date"><Input id="ck-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
          {kind === "product" && <Field label="Product" htmlFor="ck-prod"><Select id="ck-prod" required value={product} onChange={(e) => setProduct(e.target.value)}>{PRODUCTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>}
          <Whole><StateButton type="submit" state={pending ? "working" : "ready"} ready="Find out why" working="Checking" done="Checked" disabled={!ready} /></Whole>
        </FormGroup>
      </form>
      {result && !result.ok && <Line bad>{result.error}</Line>}
      {result && result.ok && person && <Answer result={result} personKind={personKind} person={person} kind={kind} refs={ref()} />}
    </div>
  );
}

function Answer({ result, personKind, person, kind, refs }: { result: Extract<CheckResult, { ok: true }>; personKind: PersonKind; person: Person; kind: string; refs: Record<string, unknown> }) {
  const blocked = result.checks.filter((c) => c.ok === false).length;
  const order = (c: CheckRow) => (c.ok === false ? 0 : c.ok === null ? 1 : 2);
  return (
    <section className="pt-4" aria-label="The answer">
      <h2 className="t-h2 mb-1 text-ink-900">{blocked === 0 ? "Nothing stops it" : blocked === 1 ? "1 thing stops it" : `${blocked} things stop it`}</h2>
      <p className="mb-4">{result.thing}, {result.person}</p>
      <div className="overflow-x-auto">
        <table className="kc-table w-full min-w-[640px] text-left">
          <thead><tr><th scope="col" style={{ width: "46%" }}>Checked</th><th scope="col">Result</th><th scope="col">What to do</th></tr></thead>
          <tbody>{[...result.checks].sort((a, b) => order(a) - order(b)).map((c) => <Reason key={c.key} c={c} personKind={personKind} person={person} kind={kind} refs={refs} thing={result.thing} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

function Reason({ c, personKind, person, kind, refs, thing }: { c: CheckRow; personKind: PersonKind; person: Person; kind: string; refs: Record<string, unknown>; thing: string }) {
  const a = c.action;
  const area = a?.area ?? null;
  const href = a?.kind === "fix" && area !== "sign_in_help" ? fixHref(area, personKind, personKind === "student" ? person.id : undefined) : null;
  return (
    <tr>
      <th scope="row">{c.label}{c.why && <small className="block font-normal">{c.why}</small>}</th>
      <td>{c.ok === true ? <State kind="ok" word="Fine" full /> : c.ok === false ? <State kind="act" word="Stops it" /> : "Good to know"}</td>
      <td>{c.ok === false && a && (
        <div className="flex flex-wrap items-center gap-2">
          {a.kind === "fix" && area === "sign_in_help" && <PanelButton kind="secondary" size={28} label="Fix it" title={`Sign-in of ${person.name}`}><SignInTools kind={personKind} id={person.id} name={person.name} /></PanelButton>}
          {href && (href.startsWith("http") ? <a href={href} className="kc-btn kc-btn-subtle kc-btn-sm">Fix it</a> : <Btn size={28} href={href}>Fix it</Btn>)}
          {a.kind === "send" && a.owner && <SendButton owner={a.owner} title={`${thing} of ${person.name}: ${c.label}`} reason={c.why ?? ""} />}
          <Btn kind="quiet" size={28} href={raiseHref(`${thing} of ${person.name}: ${c.label}`, ticketProduct(kind, refs), { check: kind, person: { kind: personKind, id: person.id }, ref: refs, reason: { label: c.label, why: c.why } })}>Ask Eternity</Btn>
        </div>
      )}</td>
    </tr>
  );
}
