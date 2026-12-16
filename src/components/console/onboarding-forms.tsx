"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as A from "@/app/console/onboarding-actions";
import { btnPrimary, btnGhost, btnDanger, inputCls, labelCls } from "@/components/console/ui";
import { KIND, OSTATUS, type Person, type OnbTask } from "@/lib/onboarding-shared";

const Req = () => <span data-req aria-hidden className="text-cx-bad"> *</span>;
function Msg({ r }: { r: A.R | null }) {
  if (!r) return null;
  return r.ok ? (r.message ? <p role="status" className="text-[13px] text-cx-text-2">{r.message}</p> : null) : <p role="alert" className="text-[13px] text-cx-bad">{r.error}</p>;
}
function useDo() {
  const router = useRouter();
  const [res, setRes] = useState<A.R | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<A.R>, after?: (r: A.R) => void) => start(async () => { const r = await fn(); setRes(r); if (r.ok) { after?.(r); router.refresh(); } });
  return { res, pending, run };
}
const field = (id: string, label: string, el: React.ReactNode, req?: boolean, cls = "") => (
  <div className={cls}><label className={labelCls} htmlFor={id}>{label}{req && <Req />}</label>{el}</div>
);

export function StartTracking({ untracked }: { untracked: { target: string; name: string }[] }) {
  const d = useDo(); const router = useRouter(); const [t, setT] = useState("");
  if (!untracked.length) return null;
  return (
    <div className="flex flex-wrap items-end gap-2">
      {field("ob-start", "Track an institution made without a quote", <select id="ob-start" value={t} onChange={(e) => setT(e.target.value)} className={inputCls}>
        <option value="">Choose</option>{untracked.map((u) => <option key={u.target} value={u.target}>{u.name}</option>)}</select>, true, "min-w-[260px]")}
      <button type="button" className={btnGhost} disabled={d.pending || !t} onClick={() => d.run(() => A.startTracking(t), (r) => r.id && router.push(`/console/onboarding/${r.id}`))}>Start tracking</button>
      <Msg r={d.res} />
    </div>
  );
}

export function OnbSettings({ id, owners, owner, target, status }: { id: number; owners: Person[]; owner: number | null; target: string | null; status: string }) {
  const d = useDo();
  const [o, setO] = useState(owner ? String(owner) : ""); const [tg, setTg] = useState(target ?? ""); const [st, setSt] = useState(status);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {field("ob-owner", "Owner (Onboarding)", <select id="ob-owner" value={o} onChange={(e) => setO(e.target.value)} className={inputCls}>
          <option value="">Not assigned</option>{owners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>)}
        {field("ob-target", "Target go-live date", <input id="ob-target" type="date" value={tg} onChange={(e) => setTg(e.target.value)} className={inputCls} />)}
        {field("ob-status", "Status", <select id="ob-status" value={st} onChange={(e) => setSt(e.target.value)} className={inputCls}>
          {Object.entries(OSTATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>, true)}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={btnPrimary} disabled={d.pending} onClick={() => d.run(() => A.saveOnboarding(id, { owner: o, target_golive: tg, status: st }))}>Save</button>
        <Msg r={d.res} />
      </div>
    </div>
  );
}

export function TaskDone({ id, done }: { id: number; done: boolean }) {
  const d = useDo();
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={btnGhost} disabled={d.pending} onClick={() => d.run(() => A.setTaskDone(id, !done))}>{done ? "Reopen" : "Mark done"}</button>
      {d.res && !d.res.ok && <Msg r={d.res} />}
    </span>
  );
}

export function TaskRemove({ id }: { id: number }) {
  const d = useDo(); const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className={btnGhost} onClick={() => setSure(true)}>Remove</button>;
  return <button type="button" className={btnDanger} disabled={d.pending} onClick={() => d.run(() => A.removeTask(id))}>Remove for good</button>;
}

/** Add a task, or change one (task given). */
export function TaskForm({ id, people, task, onDone }: { id: number; people: Person[]; task?: OnbTask; onDone?: () => void }) {
  const d = useDo();
  const [v, setV] = useState({
    kind: task?.kind ?? "training", title: task?.title ?? "", owner: task?.owner ? String(task.owner.id) : "", due_on: task?.due_on ?? "",
    scheduled_at: task?.scheduled_at ? new Date(new Date(task.scheduled_at).getTime() + 330 * 60000).toISOString().slice(0, 16) : "",
    audience: task?.audience ?? "", note: task?.note ?? "",
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const p = task ? `ot-${task.id}` : "ot-new";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {field(`${p}-kind`, "Kind", <select id={`${p}-kind`} value={v.kind} onChange={set("kind")} className={inputCls}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>, true)}
        {field(`${p}-title`, "Task", <input id={`${p}-title`} value={v.title} onChange={set("title")} className={inputCls} />, true, "sm:col-span-2")}
        {field(`${p}-owner`, "Who does it", <select id={`${p}-owner`} value={v.owner} onChange={set("owner")} className={inputCls}><option value="">Not assigned</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>)}
        {v.kind === "training"
          ? field(`${p}-when`, "Session date and time (IST)", <input id={`${p}-when`} type="datetime-local" value={v.scheduled_at} onChange={set("scheduled_at")} className={inputCls} />)
          : field(`${p}-due`, "Due date", <input id={`${p}-due`} type="date" value={v.due_on} onChange={set("due_on")} className={inputCls} />)}
        {v.kind === "training" && field(`${p}-aud`, "Who attends", <input id={`${p}-aud`} value={v.audience} onChange={set("audience")} placeholder="e.g. class teachers" className={inputCls} />)}
        {field(`${p}-note`, "Note", <input id={`${p}-note`} value={v.note} onChange={set("note")} className={inputCls} />, false, "sm:col-span-3")}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={btnPrimary} disabled={d.pending || v.title.trim().length < 2}
          onClick={() => d.run(() => A.saveTask(id, task?.id ?? null, { ...v, due_on: v.kind === "training" ? "" : v.due_on, scheduled_at: v.kind === "training" ? v.scheduled_at : "" }),
            () => { if (!task) setV({ ...v, title: "", note: "", audience: "", due_on: "", scheduled_at: "" }); onDone?.(); })}>{task ? "Save task" : "Add task"}</button>
        <Msg r={d.res} />
      </div>
    </div>
  );
}

export function TaskEdit({ id, people, task }: { id: number; people: Person[]; task: OnbTask }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className={btnGhost} onClick={() => setOpen(true)}>Edit</button>;
  return <div className="mt-2 w-full rounded-lg border border-cx-line p-3"><TaskForm id={id} people={people} task={task} onDone={() => setOpen(false)} /></div>;
}

export function BlockerForm({ id, tasks }: { id: number; tasks: { id: number; title: string }[] }) {
  const d = useDo(); const [body, setBody] = useState(""); const [task, setTask] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        {field("ob-bl", "What is blocking", <input id="ob-bl" value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} />, true, "min-w-[260px] flex-1")}
        {field("ob-bl-task", "Holds up", <select id="ob-bl-task" value={task} onChange={(e) => setTask(e.target.value)} className={inputCls}>
          <option value="">The whole onboarding</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>, false, "min-w-[200px]")}
        <button type="button" className={btnGhost} disabled={d.pending || body.trim().length < 3}
          onClick={() => d.run(() => A.addBlocker(id, task ? Number(task) : null, body), () => setBody(""))}>Add blocker</button>
      </div>
      <Msg r={d.res} />
    </div>
  );
}

export function ResolveBlocker({ id }: { id: number }) {
  const d = useDo(); const [open, setOpen] = useState(false); const [note, setNote] = useState("");
  if (!open) return <button type="button" className={btnGhost} onClick={() => setOpen(true)}>Resolve</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input aria-label="How it was resolved" value={note} onChange={(e) => setNote(e.target.value)} placeholder="How it was resolved" className={`${inputCls} w-56`} />
      <button type="button" className={btnPrimary} disabled={d.pending} onClick={() => d.run(() => A.resolveBlocker(id, note))}>Resolve</button>
      <Msg r={d.res} />
    </span>
  );
}

export function SignoffForm({ id }: { id: number }) {
  const d = useDo(); const [name, setName] = useState(""); const [on, setOn] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        {field("ob-so-name", "Signed off by (name and designation)", <input id="ob-so-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />, true, "min-w-[260px] flex-1")}
        {field("ob-so-on", "On", <input id="ob-so-on" type="date" value={on} onChange={(e) => setOn(e.target.value)} className={inputCls} />, true)}
        <button type="button" className={btnPrimary} disabled={d.pending || name.trim().length < 2 || !on} onClick={() => d.run(() => A.recordSignoff(id, name, on))}>Record sign-off</button>
      </div>
      <p className="text-[12.5px] text-cx-muted">Keep the signed copy (email or paper). Recording it ticks the sign-off task.</p>
      <Msg r={d.res} />
    </div>
  );
}
