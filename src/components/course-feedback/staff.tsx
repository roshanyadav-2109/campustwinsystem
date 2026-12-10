"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { CFB_KIND, type CfbWindow, type CfbWindows } from "@/lib/course-feedback-shared";
import { loadComments, saveSettings, saveWindow, windowAction } from "@/app/dashboard/course-feedback/actions";

type Msg = { ok: boolean; text: string } | null;
// <input type="datetime-local"> wants local "YYYY-MM-DDTHH:mm"
const local = (iso?: string) => {
  const d = iso ? new Date(iso) : new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const plus = (days: number) => new Date(Date.now() + days * 86400000).toISOString();

// New window (or change the times of one): the IQAC or academic office.
export function WindowForm({ data, edit }: { data: CfbWindows; edit?: CfbWindow }) {
  const uid = useId();
  const router = useRouter();
  const [sem, setSem] = useState(String(edit?.semesterId ?? data.semesters.find((s) => s.current)?.id ?? data.semesters[0]?.id ?? ""));
  const [kind, setKind] = useState<string>(edit?.kind ?? "mid");
  const [from, setFrom] = useState(local(edit?.opensAt));
  const [to, setTo] = useState(local(edit?.closesAt ?? plus(7)));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!edit && !data.semesters.length) return <p className="ct-meta">Add the semesters first (Settings, Programmes).</p>;
  const locked = edit?.status === "open" && new Date(edit.opensAt) <= new Date();
  const send = () => start(async () => {
    setMsg(null);
    const r = await saveWindow({ id: edit?.id, semesterId: Number(sem), kind, opensAt: new Date(from).toISOString(), closesAt: new Date(to).toISOString() });
    setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      {!edit && <>
        <Fld label="Semester" htmlFor={`${uid}-s`}><Select id={`${uid}-s`} required value={sem} onChange={(e) => setSem(e.target.value)}>{data.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
        <Fld label="Which" htmlFor={`${uid}-k`}><Select id={`${uid}-k`} required value={kind} onChange={(e) => setKind(e.target.value)}><option value="mid">{CFB_KIND.mid}</option><option value="end">{CFB_KIND.end}</option></Select></Fld>
      </>}
      <Fld label="Opens" htmlFor={`${uid}-f`}><Input id={`${uid}-f`} type="datetime-local" required disabled={locked} value={from} onChange={(e) => setFrom(e.target.value)} /></Fld>
      <Fld label="Closes" htmlFor={`${uid}-t`}><Input id={`${uid}-t`} type="datetime-local" required value={to} onChange={(e) => setTo(e.target.value)} /></Fld>
      <div className="flex items-end gap-2 sm:col-span-4"><Btn kind="primary" disabled={pending} onClick={send}>{pending ? "Saving" : edit ? "Save times" : "Make window"}</Btn></div>
      {msg && <div className="sm:col-span-4"><Note ok={msg.ok}>{msg.text}</Note></div>}
    </div>
  );
}

// Open, refresh, remind, close or delete one window.
export function WindowButtons({ w }: { w: CfbWindow }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const act = (what: "open" | "refresh" | "close" | "delete" | "remind", ask?: string) => {
    if (ask && !confirm(ask)) return;
    start(async () => {
      setMsg(null);
      const r = await windowAction(w.id, what);
      setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  };
  const live = w.status === "open" && !w.closed;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {w.status === "draft" && <Btn size={28} kind="quiet" disabled={pending} onClick={() => act("delete", "Delete this draft window?")}>Delete</Btn>}
        {live && <Btn size={28} kind="quiet" disabled={pending} onClick={() => act("refresh")}>Add late registrations</Btn>}
        {live && <Btn size={28} kind="secondary" disabled={pending} onClick={() => act("remind")}>Remind students</Btn>}
        {w.status !== "draft" && w.status !== "closed" && <Btn size={28} kind="secondary" disabled={pending} onClick={() => act("close", "Close now? Students can no longer answer, and results show.")}>Close</Btn>}
        {w.status === "draft" && <Btn size={28} kind="primary" disabled={pending} onClick={() => act("open")}>Open</Btn>}
      </div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}

// The comments for one teacher, loaded on demand (only after closing and over the minimum; the database checks).
export function Comments({ windowId, courseId, staffId, count }: { windowId: number; courseId: number; staffId: number; count: number }) {
  const [list, setList] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!count) return <span className="ct-meta">None</span>;
  if (list) return <ul className="flex flex-col gap-1">{list.map((c, i) => <li key={i} className="text-[13px]">“{c}”</li>)}</ul>;
  return (
    <>
      <button type="button" className="ct-more ml-0!" disabled={pending} onClick={() => start(async () => { const r = await loadComments(windowId, courseId, staffId); if (r.ok) setList(r.comments); else setErr(r.error); })}>
        {pending ? "Loading" : `${count} comment${count === 1 ? "" : "s"}`}
      </button>
      {err && <Note ok={false}>{err}</Note>}
    </>
  );
}

// The questions and rules, per institution (the IQAC or academic office).
export function SettingsForm({ min, hallTicket, questions, isDefault }: { min: number; hallTicket: boolean; questions: string[]; isDefault: boolean }) {
  const uid = useId();
  const router = useRouter();
  const [m, setM] = useState(String(min));
  const [ht, setHt] = useState(hallTicket);
  const [q, setQ] = useState(questions.join("\n"));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    setMsg(null);
    const r = await saveSettings({ min: Number(m), hallTicket: ht, questions: q.split(/\r?\n/) });
    setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });
  return (
    <div className="flex flex-col gap-4">
      <Fld label="Questions, one per line (each rated 1 to 5)" htmlFor={`${uid}-q`} hint={isDefault ? "This is the standard set (UGC / NAAC style). Leave it, or write your own." : "Clear the box to go back to the standard set."}>
        <Textarea id={`${uid}-q`} rows={10} value={q} onChange={(e) => setQ(e.target.value)} />
      </Fld>
      <div className="grid gap-3 sm:grid-cols-3">
        <Fld label="Fewest answers before a teacher's result shows" htmlFor={`${uid}-m`} hint="Below this, nobody sees scores or comments, so no student can be guessed.">
          <Input id={`${uid}-m`} type="number" required min={3} max={50} value={m} onChange={(e) => setM(e.target.value)} />
        </Fld>
      </div>
      <label className="flex items-center gap-2 text-[14px]">
        <input type="checkbox" checked={ht} onChange={(e) => setHt(e.target.checked)} />
        Students give end-semester feedback before downloading the hall ticket
      </label>
      <div><Btn kind="primary" disabled={pending} onClick={send}>{pending ? "Saving" : "Save"}</Btn></div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
