import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when, isPast, type Person } from "@/lib/leads";
import { Section, inputCls, inputBase, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addTask, doneTask } from "../../tasks/actions";

type T = { id: number; title: string; due_at: string; owner_id: string | null };

// Tasks on one enquiry: the open ones with a Done button, and a form to add one.
export async function TasksBox({ ctx, leadId, counsellors, canWork }: { ctx: Ctx; leadId: number; counsellors: Person[]; canWork: boolean }) {
  const { data } = await loose(ctx.db).from("task").select("id, title, due_at, owner_id").eq("lead_id", leadId).is("done_at", null).order("due_at").limit(50);
  const tasks = (data ?? []) as T[];
  const names = new Map(counsellors.map((p) => [p.user_id, p.name]));
  if (!tasks.length && !canWork) return null;
  return (
    <Section title="Tasks">
      {tasks.length > 0 && (
        <ul className="mb-4 space-y-2">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-start justify-between gap-3 text-[13.5px]">
              <div className="min-w-0">
                <p className="text-cx-text">{t.title}</p>
                <p className={`text-[12px] ${isPast(t.due_at) ? "text-cx-bad" : "text-cx-muted"}`}>{when(t.due_at)}{t.owner_id && t.owner_id !== ctx.userId ? ` · ${names.get(t.owner_id) ?? "another counsellor"}` : ""}</p>
              </div>
              {canWork && (t.owner_id === ctx.userId || ctx.isHead) && (
                <ActionForm action={doneTask}><input type="hidden" name="task" value={t.id} /><Submit className={btnGhost} pending="Saving">Done</Submit></ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWork && (
        <ActionForm action={addTask} reset className="space-y-3">
          <input type="hidden" name="lead" value={leadId} />
          <div><label htmlFor="task-title" className={labelCls}>Task<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="task-title" name="title" required maxLength={200} placeholder="Send the fee structure" className={inputCls} /></div>
          <div><label htmlFor="task-due" className={labelCls}>Due<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="task-due" name="due_at" type="datetime-local" required className={inputBase} /></div>
          {ctx.isHead && (
            <div><label htmlFor="task-owner" className={labelCls}>Give it to</label>
              <select id="task-owner" name="owner_id" defaultValue="" className={inputCls}><option value="">Me</option>{counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}</select></div>
          )}
          <Submit className={btnPrimary} pending="Adding">Add task</Submit>
        </ActionForm>
      )}
    </Section>
  );
}
