"use client";
// A lesson planned ahead (1106): the day, the topics, what the class reads first and the teacher's own note. Links are saved with
// it; files are added once it is saved.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPlanFile, planFileLink, removePlan, removePlanFile, savePlan, signPlanUpload } from "@/app/dashboard/lessons/actions";
import type { PlanRow } from "@/components/lessons/lessons";
import { Btn, Fld, IconBtn, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, StateButton } from "@/ui/kit";

type Msg = { ok: boolean; text: string } | null;
type Unit = { title: string; topics: { id: number; title: string; covered: string | null }[] };

export function PlanForm({ plan, us, today, sectionId, subjectId, onGone, onSaved }: {
  plan: PlanRow | null; us: Unit[]; today: string; sectionId: number; subjectId: number; onGone: () => void; onSaved: (id: number) => void;
}) {
  const next = us.flatMap((u) => u.topics).find((t) => !t.covered);
  const [f, setF] = useState({ date: plan?.on_date ?? today, period: plan?.period ? String(plan.period) : "", read: plan?.read_first ?? "", note: plan?.note ?? "" });
  const [picked, setPicked] = useState<number[]>(plan ? plan.topics.map((t) => t.id) : next ? [next.id] : []);
  const [links, setLinks] = useState(plan?.links.length ? plan.links : [{ title: "", url: "" }]);
  const [msg, setMsg] = useState<Msg>(null);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const put = (x: Partial<typeof f>) => { setMsg(null); setF({ ...f, ...x }); };
  const link = (i: number, x: Partial<{ title: string; url: string }>) => { setMsg(null); setLinks(links.map((l, j) => (j === i ? { ...l, ...x } : l))); };
  const said = (r: { ok: true; message: string } | { ok: false; error: string }) => { setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) router.refresh(); return r.ok; };
  const save = () => start(async () => {
    const r = await savePlan({ id: plan?.id ?? null, sectionId, subjectId, date: f.date, period: f.period.trim() ? Number(f.period) : null, topics: picked, read: f.read, note: f.note, links });
    if (said(r) && r.ok && r.id && !plan) onSaved(r.id);
  });
  const upload = (file: File) => start(async () => {
    if (!plan) return;
    const s = await signPlanUpload(plan.id, file.type, file.size);
    if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
    const sent = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } }).catch(() => null);
    if (!sent?.ok) { setMsg({ ok: false, text: "Upload failed. Please try again." }); return; }
    said(await addPlanFile(plan.id, file.name.replace(/\.[^.]+$/, "").slice(0, 160), s.key));
  });
  const open = async (id: number) => {
    const w = window.open("about:blank", "_blank"), r = await planFileLink(id);
    if (r.ok && w) { w.opener = null; w.location.href = r.url; } else { w?.close(); setMsg({ ok: false, text: r.ok ? "Allow pop-ups to open the file." : r.error }); }
  };
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
        <Fld label="Date" htmlFor="lp-date"><Input required id="lp-date" type="date" min={today} value={f.date} onChange={(e) => put({ date: e.target.value })} /></Fld>
        <Fld label="Period" htmlFor="lp-period"><Input id="lp-period" inputMode="numeric" value={f.period} onChange={(e) => put({ period: e.target.value })} /></Fld>
      </div>
      {us.some((u) => u.topics.length) && <div className="flex max-h-72 flex-col gap-4 overflow-y-auto">{us.filter((u) => u.topics.length).map((u, i) => (
        <fieldset key={i}><legend className="mb-1 font-semibold">{u.title}</legend>
          <div className="flex flex-col">{u.topics.map((t) => <Checkbox key={t.id} label={t.covered ? `${t.title} (covered)` : t.title} checked={picked.includes(t.id)} onChange={(e) => { setMsg(null); setPicked(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id)); }} />)}</div>
        </fieldset>
      ))}</div>}
      <Fld label="Read before class" htmlFor="lp-read" hint="Students and parents see this."><Textarea id="lp-read" rows={3} maxLength={1000} value={f.read} onChange={(e) => put({ read: e.target.value })} /></Fld>
      {links.map((l, i) => (
        <div key={i} className="grid gap-3">
          <Fld label={links.length > 1 ? `Link ${i + 1}` : "Link to read"} htmlFor={`lp-url${i}`}><Input id={`lp-url${i}`} inputMode="url" placeholder="https://" value={l.url} onChange={(e) => link(i, { url: e.target.value })} /></Fld>
          {l.url.trim() && <Fld label="Link name" htmlFor={`lp-name${i}`}><Input id={`lp-name${i}`} value={l.title} onChange={(e) => link(i, { title: e.target.value })} /></Fld>}
        </div>
      ))}
      {links.length < 10 && <div><Btn size={28} icon="new" onClick={() => setLinks([...links, { title: "", url: "" }])}>Another link</Btn></div>}
      <Fld label="Your plan for the class" htmlFor="lp-note" hint="Only staff see this."><Textarea id="lp-note" rows={4} maxLength={2000} value={f.note} onChange={(e) => put({ note: e.target.value })} /></Fld>
      {plan && <section>
        <h3 className="mb-2 font-semibold">Files to read</h3>
        {plan.files.length > 0 && <ul className="mb-2 flex flex-col gap-1">{plan.files.map((x) => (
          <li key={x.id} className="flex min-h-11 items-center gap-2"><button type="button" className="min-w-0 flex-1 text-left underline underline-offset-[3px]" onClick={() => open(x.id)}>{x.title}</button>
            <IconBtn icon="trash" label={`Remove ${x.title}`} disabled={pending} onClick={() => start(async () => { said(await removePlanFile(x.id)); })} /></li>
        ))}</ul>}
        <label className={`ct-btn cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--k-ink)] ${pending ? "opacity-50" : ""}`}>{pending ? "Working" : "Add a file"}
          <input type="file" className="sr-only" aria-label="File to read before class" accept=".pdf,.docx,.pptx,.xlsx,.jpg,.jpeg,.png" disabled={pending} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) upload(x); }} /></label>
      </section>}
      {msg && !sure && <Note ok={msg.ok}>{msg.text}</Note>}
      <div className="flex flex-wrap gap-2">
        <StateButton type="submit" state={pending ? "working" : msg?.ok ? "done" : "ready"} ready="Save plan" working="Saving" done="Saved" />
        {plan && <Btn kind="danger" disabled={pending} onClick={() => { setMsg(null); setSure(true); }}>Remove plan</Btn>}
      </div>
      {plan && <ConfirmDialog open={sure} onClose={() => setSure(false)} title="Remove this plan?" confirm="Remove" busy={pending} error={msg && !msg.ok ? msg.text : null}
        onConfirm={() => start(async () => { if (said(await removePlan(plan.id))) { setSure(false); onGone(); } })} />}
    </form>
  );
}
