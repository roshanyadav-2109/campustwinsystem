import { PickField } from "@/components/picker";
import { peopleOptions } from "@/lib/options";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { when, isPast, type Person } from "@/lib/leads";
import { Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addTask, doneTask } from "../../tasks/actions";

type T = { id: number; title: string; due_at: string; owner_id: string | null };

// The open tasks of one enquiry, each with a Done button.
export async function TasksBox({ ctx, leadId, counsellors, canWork, add }: { ctx: Ctx; leadId: number; counsellors: Person[]; canWork: boolean; add?: React.ReactNode }) {
  const { data } = await loose(ctx.db).from("task").select("id, title, due_at, owner_id").eq("lead_id", leadId).is("done_at", null).order("due_at").limit(50);
  const tasks = (data ?? []) as T[];
  const names = new Map(counsellors.map((p) => [p.user_id, p.name]));
  return (
    <Section title="Tasks" right={add}>
      {tasks.length ? (
        <ul className="divide-y divide-cx-line">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px] first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="font-medium">{t.title}</p>
                <p className={`text-[12.5px] ${isPast(t.due_at) ? "text-cx-bad" : "text-cx-muted"}`}>{when(t.due_at)}{t.owner_id && t.owner_id !== ctx.userId ? `, ${names.get(t.owner_id) ?? "another counsellor"}` : ""}</p>
              </div>
              {canWork && (t.owner_id === ctx.userId || ctx.isHead) && <ActionForm action={doneTask}><input type="hidden" name="task" value={t.id} /><Submit className={btnGhost} pending="Saving">Done</Submit></ActionForm>}
            </li>
          ))}
        </ul>
      ) : <p className="py-4 text-center text-[13.5px] text-cx-muted">No open tasks</p>}
    </Section>
  );
}

export function TaskForm({ leadId, counsellors, head }: { leadId: number; counsellors: Person[]; head: boolean }) {
  return (
    <ActionForm action={addTask} reset className="space-y-4">
      <input type="hidden" name="lead" value={leadId} />
      <div><label htmlFor="task-title" className={labelCls}>Task<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="task-title" name="title" required maxLength={200} placeholder="Send the fee structure" className={inputCls} /></div>
      <div><label htmlFor="task-due" className={labelCls}>Due<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="task-due" name="due_at" type="datetime-local" required className={inputCls} /></div>
      {head && <div><label htmlFor="task-owner" className={labelCls}>Give it to</label>
        <PickField id="task-owner" name="owner_id" defaultValue="" className={inputCls} options={[["", "Me", { icon: "team" }], ...peopleOptions(counsellors)]} /></div>}
      <Submit className={btnPrimary} pending="Adding">Add task</Submit>
    </ActionForm>
  );
}
