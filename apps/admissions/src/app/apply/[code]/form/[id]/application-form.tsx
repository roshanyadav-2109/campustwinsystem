"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { condOk, visibility } from "@/lib/conditions";
import { saveApplication, withdraw, type SaveResult } from "../../actions";
import type { PortalForm } from "@/lib/portal";

const input = "w-full rounded-md border border-cx-line-strong bg-cx-card px-2.5 py-2 text-[14px] text-cx-text outline-none focus:border-cx-text focus:ring-1 focus:ring-cx-text disabled:bg-cx-raised";
const label = "mb-1 block text-[13px] font-medium text-cx-text-2";
const card = "rounded-[10px] border border-cx-line bg-cx-card p-5";
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const CATS: [string, string][] = [["general", "General"], ["obc", "OBC"], ["sc", "SC"], ["st", "ST"], ["ews", "EWS"]];

// The application: standard college details, programme choices, the institution's own questions, the documents it will ask for,
// and the declaration. "Save" keeps a draft; "Submit" checks everything and sends it. Read-only once sent (unless returned).
export function ApplicationForm({ code, data, consent, codes, school }: { code: string; data: PortalForm; consent: string; codes: Record<string, string>; school?: boolean }) {
  const [state, run, pending] = useActionState<SaveResult, FormData>(saveApplication, null);
  const [wState, wRun, wPending] = useActionState<SaveResult, FormData>(withdraw, null);
  useEffect(() => { const g = state?.go ?? wState?.go; if (g) window.location.assign(g); }, [state, wState]);
  const a = (data.application ?? {}) as Record<string, string | number | boolean | null | Record<string, string>>;
  const v = (k: string) => (a[k] == null ? "" : String(a[k]));
  const ans = (a.answers ?? {}) as Record<string, string>;
  const status = String(a.status ?? "draft");
  const locked = !(status === "draft" || status === "returned");
  // what the conditions read (1054): the standard fields and the answers, as the applicant types
  const formRef = useRef<HTMLFormElement>(null);
  const read = (f: FormData | null): { std: Record<string, string>; answers: Record<string, string> } => {
    const g = (k: string) => (f ? String(f.get(k) ?? "") : v(k));
    const chk = (k: string) => (f ? f.get(k) === "on" : a[k] === true);
    const answers: Record<string, string> = {};
    for (const q of data.form.fields) answers[q.key] = f ? String(f.get(`q_${q.key}`) ?? "") : ans[q.key] ?? "";
    return { std: { programme: codes[g("programme1_id")] ?? "", category: g("category"), gender: g("gender"), pwd: chk("pwd") ? "yes" : "no", domicile_state: g("domicile_state"),
      last_exam_pct: g("last_exam_pct"), last_exam: g("last_exam"), entrance_exam: g("entrance_exam"), wants_hostel: chk("wants_hostel") ? "yes" : "no" }, answers };
  };
  const [vals, setVals] = useState(() => read(null));
  const vis = visibility(data.form.fields, vals.std, vals.answers);
  const onChange = () => { if (formRef.current) setVals(read(new FormData(formRef.current))); };
  const fee = (id: unknown) => data.form.fee ?? data.programmes.find((p) => String(p.id) === String(id))?.fee ?? null;
  return (
    <div className="space-y-4">
      <form ref={formRef} action={run} onChange={onChange} className="space-y-4">
        <input type="hidden" name="code" value={code} /><input type="hidden" name="form" value={data.form.id} />
        <fieldset disabled={locked} className="space-y-4">
          <section className={card}>
            <h2 className="mb-3 text-[15px] font-semibold text-cx-text">{school ? "Class" : "Programme"}</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n}><label htmlFor={`p${n}`} className={label}>{n === 1 ? "First choice" : n === 2 ? "Second choice" : "Third choice"}{n === 1 && <Req />}</label>
                  <select id={`p${n}`} name={`programme${n}_id`} defaultValue={v(`programme${n}_id`)} className={input}>
                    <option value="">{n === 1 ? "Choose" : "None"}</option>
                    {data.programmes.map((p) => <option key={p.id} value={p.id}>{p.name}{p.campus ? ` (${p.campus})` : ""}</option>)}
                  </select></div>
              ))}
            </div>
            {data.programmes.some((p) => p.eligibility) && (
              <ul className="mt-3 space-y-1 text-[12.5px] text-cx-muted">{data.programmes.filter((p) => p.eligibility).map((p) => <li key={p.id}><b className="font-medium text-cx-text-2">{p.name}:</b> {p.eligibility}</li>)}</ul>
            )}
          </section>
          <section className={card}>
            <h2 className="mb-3 text-[15px] font-semibold text-cx-text">About you</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><label htmlFor="full_name" className={label}>{school ? "Child's full name as in the birth certificate" : "Full name as in Class 10 certificate"}<Req /></label><input id="full_name" name="full_name" maxLength={120} defaultValue={v("full_name")} className={input} /></div>
              <div><label htmlFor="dob" className={label}>Date of birth<Req /></label><input id="dob" name="dob" type="date" defaultValue={v("dob")} className={input} /></div>
              <div><label htmlFor="gender" className={label}>Gender<Req /></label>
                <select id="gender" name="gender" defaultValue={v("gender")} className={input}><option value="">Choose</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></div>
              <div><label htmlFor="phone" className={label}>Mobile<Req /></label><input id="phone" name="phone" type="tel" maxLength={20} defaultValue={v("phone")} className={input} /></div>
              <div><label className={label}>Email</label><input value={data.email} readOnly className={input} /></div>
              <div><label htmlFor="category" className={label}>Category<Req /></label>
                <select id="category" name="category" defaultValue={v("category")} className={input}><option value="">Choose</option>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label htmlFor="domicile_state" className={label}>State of domicile</label><input id="domicile_state" name="domicile_state" maxLength={60} defaultValue={v("domicile_state")} className={input} /></div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="pwd" defaultChecked={a.pwd === true} className="h-4 w-4 accent-cx-text" /> Person with disability (PwD)</label>
              <div className="sm:col-span-2"><label htmlFor="address" className={label}>Address</label><input id="address" name="address" maxLength={400} defaultValue={v("address")} className={input} /></div>
              <div><label htmlFor="parent_name" className={label}>Parent&apos;s name</label><input id="parent_name" name="parent_name" maxLength={120} defaultValue={v("parent_name")} className={input} /></div>
              <div><label htmlFor="parent_phone" className={label}>Parent&apos;s mobile</label><input id="parent_phone" name="parent_phone" type="tel" maxLength={20} defaultValue={v("parent_phone")} className={input} /></div>
            </div>
          </section>
          <section className={card}>
            <h2 className="mb-3 text-[15px] font-semibold text-cx-text">Education</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="last_exam" className={label}>{school ? "Last class passed or studying in" : "Last exam passed or appearing"}<Req /></label><input id="last_exam" name="last_exam" maxLength={80} placeholder={school ? "Class 5, Nursery" : "Class 12, B.Sc"} defaultValue={v("last_exam")} className={input} /></div>
              <div><label htmlFor="last_exam_board" className={label}>Board or university</label><input id="last_exam_board" name="last_exam_board" maxLength={80} placeholder="CBSE, RBSE" defaultValue={v("last_exam_board")} className={input} /></div>
              <div><label htmlFor="last_exam_pct" className={label}>Marks (%)</label><input id="last_exam_pct" name="last_exam_pct" type="number" min={0} max={100} step="0.01" defaultValue={v("last_exam_pct")} className={input} /></div>
              <label className="flex items-center gap-2 self-end pb-2 text-[13.5px] text-cx-text"><input type="checkbox" name="result_awaited" defaultChecked={a.result_awaited === true} className="h-4 w-4 accent-cx-text" /> Result awaited</label>
              <div><label htmlFor="entrance_exam" className={label}>Entrance exam</label><input id="entrance_exam" name="entrance_exam" maxLength={60} placeholder="JEE Main, CUET, CAT" defaultValue={v("entrance_exam")} className={input} /></div>
              <div><label htmlFor="entrance_score" className={label}>Score or rank</label><input id="entrance_score" name="entrance_score" maxLength={30} defaultValue={v("entrance_score")} className={input} /></div>
            </div>
          </section>
          {data.form.fields.length > 0 && (
            <section className={card}>
              <h2 className="mb-3 text-[15px] font-semibold text-cx-text">More about you</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.form.fields.filter((q) => vis.shown.has(q.key)).map((q) => q.type === "section" ? (
                  <h3 key={q.key} className="pt-2 text-[14px] font-semibold text-cx-text sm:col-span-2">{q.label}</h3>
                ) : (
                  <div key={q.key} className={q.type === "textarea" ? "sm:col-span-2" : ""}>
                    <label htmlFor={`q_${q.key}`} className={label}>{q.label}{vis.needed.has(q.key) && <Req />}</label>
                    {q.type === "textarea" ? <textarea id={`q_${q.key}`} name={`q_${q.key}`} rows={3} maxLength={2000} defaultValue={ans[q.key] ?? ""} className={input} />
                      : q.type === "select" ? <select id={`q_${q.key}`} name={`q_${q.key}`} defaultValue={ans[q.key] ?? ""} className={input}><option value="">Choose</option>{(q.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
                      : q.type === "yesno" ? <select id={`q_${q.key}`} name={`q_${q.key}`} defaultValue={ans[q.key] ?? ""} className={input}><option value="">Choose</option><option value="Yes">Yes</option><option value="No">No</option></select>
                      : <input id={`q_${q.key}`} name={`q_${q.key}`} type={q.type === "number" ? "number" : q.type === "date" ? "date" : "text"} maxLength={2000} defaultValue={ans[q.key] ?? ""} className={input} />}
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className={card}>
            <h2 className="mb-3 text-[15px] font-semibold text-cx-text">Hostel and transport</h2>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="wants_hostel" defaultChecked={a.wants_hostel === true} className="h-4 w-4 accent-cx-text" /> I may need a hostel room</label>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="wants_transport" defaultChecked={a.wants_transport === true} className="h-4 w-4 accent-cx-text" /> I may need college transport</label>
            </div>
          </section>
          {data.form.documents.length > 0 && (
            <section className={card}>
              <h2 className="mb-1 text-[15px] font-semibold text-cx-text">Documents</h2>
              <p className="mb-2 text-[13px] text-cx-muted">Keep these ready. Save your application once, then upload each file in the Documents section below the form.</p>
              <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-cx-text-2">{data.form.documents.filter((d) => condOk(d.show_if, { ...vals.std, ...vals.answers })).map((d) => <li key={d.kind}>{d.label}{d.required ? " (needed)" : ""}</li>)}</ul>
            </section>
          )}
          <section className={card}>
            {fee(a.programme1_id) != null && <p className="mb-3 text-[13.5px] text-cx-text-2">Application fee: <b className="font-medium text-cx-text">₹{Number(fee(a.programme1_id)).toLocaleString("en-IN")}</b>. You pay it after you submit.</p>}
            <label className="flex items-start gap-2 text-[13.5px] leading-5 text-cx-text"><input type="checkbox" name="consent" className="mt-0.5 h-4 w-4 shrink-0 accent-cx-text" /><span>The details I have given are true. {consent}</span></label>
          </section>
        </fieldset>
        {state?.error && <p role="alert" className="text-[13.5px] text-cx-bad">{state.error}</p>}
        {state?.ok && <p role="status" className="text-[13.5px] text-cx-text">{state.ok}</p>}
        {!locked && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="intent" value="save" disabled={pending} className="inline-flex h-10 items-center rounded-md border border-cx-line-strong bg-cx-card px-4 text-[14px] font-medium text-cx-text hover:bg-cx-raised disabled:opacity-50">Save and finish later</button>
            <button type="submit" name="intent" value="submit" disabled={pending} className="inline-flex h-10 items-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black disabled:opacity-50">{pending ? "Working" : "Submit application"}</button>
          </div>
        )}
      </form>
      {a.id != null && ["draft", "submitted", "returned", "under_review"].includes(status) && (
        <form action={wRun} className="pt-2">
          <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={String(a.id)} />
          <button type="submit" disabled={wPending} className="text-[13px] text-cx-muted underline-offset-2 hover:text-cx-bad hover:underline">Withdraw this application</button>
          {wState?.error && <p role="alert" className="text-[13px] text-cx-bad">{wState.error}</p>}
        </form>
      )}
    </div>
  );
}
