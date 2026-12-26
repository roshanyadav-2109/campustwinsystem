import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";
import { fmtDate, fmtWhen, PRIORITY_LABEL } from "@/lib/format";
import { TASK_STATUS, TASK_STATUS_LABEL, TASK_STATUS_TONE, RECUR, RECUR_LABEL, type TaskView } from "@/lib/tasks";
import { Section, Status, inputCls, labelCls, btnGhost, btnDanger, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setStatus, addItem, toggleItem, removeItem, addComment, updateTask, deleteTask } from "../actions";

export const metadata = { title: "Task" };
export const dynamic = "force-dynamic";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requireSetUp();
  const { data, error } = await loose(ctx.db).rpc("task_view", { p_task: Number(id) });
  if (error || !data) notFound();
  const v = data as TaskView;
  const k = v.task;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const overdue = k.status !== "done" && !!k.due_date && k.due_date < today;
  const agents = v.can_edit ? await agentMap(ctx.db, ctx.org.id) : null;
  const people = agents ? (v.can_assign_others ? agents.list : agents.list.filter((a) => a.id === ctx.userId)) : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-4">
        <Section title={k.title} right={<Status tone={TASK_STATUS_TONE[k.status] ?? "off"}>{TASK_STATUS_LABEL[k.status]}</Status>}>
          {k.description && <p className="mb-4 whitespace-pre-wrap text-[13.5px] text-cx-text-2">{k.description}</p>}
          <dl className="grid gap-x-8 gap-y-3 text-[13.5px] sm:grid-cols-3">
            <div><dt className="text-cx-muted">Given to</dt><dd className="text-cx-text">{v.assignees.map((a) => a.name).join(", ") || "Nobody"}</dd></div>
            <div><dt className="text-cx-muted">Due</dt><dd className={overdue ? "text-cx-bad" : "text-cx-text"}>{k.due_date ? `${fmtDate(k.due_date)}${overdue ? ", overdue" : ""}` : "No date"}</dd></div>
            <div><dt className="text-cx-muted">Priority</dt><dd className="text-cx-text">{PRIORITY_LABEL[k.priority] ?? k.priority}</dd></div>
            <div><dt className="text-cx-muted">Given by</dt><dd className="text-cx-text">{k.created_by_name}, {fmtDate(k.created_at)}</dd></div>
            {k.recur && <div><dt className="text-cx-muted">Repeats</dt><dd className="text-cx-text">{RECUR_LABEL[k.recur]}{k.recur_until ? ` until ${fmtDate(k.recur_until)}` : ""}</dd></div>}
            {k.completed_at && <div><dt className="text-cx-muted">Finished</dt><dd className="text-cx-text">{fmtWhen(k.completed_at)}</dd></div>}
            {v.meeting && <div><dt className="text-cx-muted">From the meeting</dt><dd><Link href={`/meetings/${v.meeting.id}`} className={linkCls}>{v.meeting.title}, {fmtDate(v.meeting.held_on)}</Link></dd></div>}
            {v.file && <div><dt className="text-cx-muted">Linked file</dt><dd><Link href={`/files/${v.file.id}`} className={linkCls}>{v.file.file_no}: {v.file.subject}</Link></dd></div>}
            {v.ticket && <div><dt className="text-cx-muted">Linked request</dt><dd><Link href={`/tickets/${v.ticket.id}`} className={linkCls}>{v.ticket.ref}: {v.ticket.subject}</Link></dd></div>}
          </dl>
          {v.can_status && (
            <ActionForm action={setStatus} className="mt-5 flex flex-wrap items-center gap-2 border-t border-cx-line pt-4">
              <input type="hidden" name="task" value={k.id} />
              <span className="text-[13px] text-cx-muted">Move to</span>
              {TASK_STATUS.filter(([s]) => s !== k.status).map(([s, l]) => <button key={s} name="status" value={s} className={btnGhost}>{l}</button>)}
            </ActionForm>
          )}
        </Section>

        <Section title="Checklist" desc={v.items.length ? `${v.items.filter((i) => i.done).length} of ${v.items.length} done` : undefined}>
          <ul className="space-y-2">
            {v.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 text-[13.5px]">
                <ActionForm action={toggleItem} className="flex items-center gap-2">
                  <input type="hidden" name="item" value={i.id} /><input type="hidden" name="done" value={i.done ? "0" : "1"} />
                  <button disabled={!v.can_status} aria-label={i.done ? "Mark not done" : "Mark done"} className={`flex h-4 w-4 items-center justify-center rounded border ${i.done ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card"} disabled:opacity-60`}>{i.done ? <span aria-hidden className="text-[10px] leading-none">✓</span> : null}</button>
                  <span className={i.done ? "text-cx-muted line-through" : "text-cx-text"}>{i.label}</span>
                </ActionForm>
                {v.can_status && <ActionForm action={removeItem}><input type="hidden" name="item" value={i.id} /><button className={btnQuiet}>Remove</button></ActionForm>}
              </li>
            ))}
            {!v.items.length && <li className="text-[13.5px] text-cx-muted">No checklist.</li>}
          </ul>
          {v.can_status && (
            <ActionForm action={addItem} className="mt-4 flex gap-2 border-t border-cx-line pt-4">
              <input type="hidden" name="task" value={k.id} />
              <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">New checklist item <input name="label" required maxLength={200} placeholder="New item" aria-label="New checklist item" className={inputCls} /></label>
              <Submit className={btnGhost}>Add</Submit>
            </ActionForm>
          )}
        </Section>

        <Section title="Comments">
          <ul className="space-y-3">
            {v.comments.map((c) => (
              <li key={c.id} className="text-[13.5px]"><p className="whitespace-pre-wrap text-cx-text-2">{c.body}</p><p className="mt-0.5 text-[12.5px] text-cx-muted">{c.author_name}, {fmtWhen(c.created_at)}</p></li>
            ))}
            {!v.comments.length && <li className="text-[13.5px] text-cx-muted">No comments yet.</li>}
          </ul>
          {v.can_comment && (
            <ActionForm action={addComment} className="mt-4 border-t border-cx-line pt-4">
              <input type="hidden" name="task" value={k.id} />
              <label className="block text-[12.5px] text-cx-muted">Comment <textarea name="body" required rows={2} maxLength={2000} aria-label="Comment" className={inputCls} /></label>
              <div className="mt-2"><Submit className={btnGhost}>Comment</Submit></div>
            </ActionForm>
          )}
        </Section>
      </div>

      {v.can_edit && agents && (
        <div className="space-y-4">
          <Section title="Change the task">
            <ActionForm action={updateTask} className="space-y-3">
              <input type="hidden" name="task" value={k.id} />
              <input type="hidden" name="assignee_present" value="1" />
              {v.file && <input type="hidden" name="file" value={v.file.id} />}
              {v.ticket && <input type="hidden" name="ticket" value={v.ticket.id} />}
              <div><label htmlFor="t" className={labelCls}>Title</label><input id="t" name="title" required defaultValue={k.title} maxLength={200} className={inputCls} /></div>
              <div><label htmlFor="d" className={labelCls}>Description</label><textarea id="d" name="description" rows={3} defaultValue={k.description ?? ""} maxLength={4000} className={inputCls} /></div>
              <div><label htmlFor="du" className={labelCls}>Due date</label><input id="du" name="due_date" type="date" defaultValue={k.due_date ?? ""} className={inputCls} /></div>
              <div><label htmlFor="p" className={labelCls}>Priority</label>
                <select id="p" name="priority" defaultValue={k.priority} className={inputCls}>{["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></div>
              <div><label htmlFor="r" className={labelCls}>Repeat</label>
                <select id="r" name="recur" defaultValue={k.recur ?? ""} className={inputCls}>{RECUR.map(([x, l]) => <option key={x} value={x}>{l}</option>)}</select></div>
              <div><label htmlFor="ru" className={labelCls}>Repeat until</label><input id="ru" name="recur_until" type="date" defaultValue={k.recur_until ?? ""} className={inputCls} /></div>
              <fieldset>
                <legend className={labelCls}>Given to</legend>
                <div className="space-y-1">
                  {people.map((a) => <label key={a.id} className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="assignee" value={a.id} defaultChecked={v.assignees.some((x) => x.user_id === a.id)} className="accent-cx-text" />{a.name}</label>)}
                </div>
              </fieldset>
              <Submit className={btnGhost}>Save</Submit>
            </ActionForm>
            <ActionForm action={deleteTask} className="mt-4 border-t border-cx-line pt-4">
              <input type="hidden" name="task" value={k.id} />
              <Submit className={btnDanger} pending="Deleting">Delete task</Submit>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
