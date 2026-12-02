import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { ROLE_LABEL, TASK_ROLES } from "@/lib/recruit";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addTask, deleteTask, setTask, startOnboarding } from "./actions";

export const metadata = { title: "Onboarding" };

type Task = {
  id: number; employee_id: number; title: string; detail: string | null; assignee_role: string; assignee_employee_id: number | null;
  due_on: string | null; document_kind: string | null; status: string; note: string | null; sort: number;
};

function TaskRow({ t, can, hr }: { t: Task; can: boolean; hr: boolean }) {
  const late = t.status === "pending" && t.due_on && t.due_on < todayIST();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className={`text-[14px] ${t.status === "pending" ? "font-medium text-cx-text" : "text-cx-muted line-through"}`}>{t.title}</p>
        <p className="text-[12.5px] text-cx-muted">
          {ROLE_LABEL[t.assignee_role]}{t.due_on ? ` · due ${fmtDate(t.due_on)}` : ""}{t.document_kind ? " · needs a document" : ""}
          {late && <span className="ml-1.5 text-cx-bad">Overdue</span>}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {t.status === "pending" && can && (
          <ActionForm action={setTask}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value="done" /><Submit className={btnGhost} pending="Saving">Mark done</Submit></ActionForm>
        )}
        {t.status !== "pending" && can && (
          <ActionForm action={setTask}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value="pending" /><Submit className={btnQuiet} pending="Saving">Reopen</Submit></ActionForm>
        )}
        {t.status === "pending" && hr && (
          <ActionForm action={setTask}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="status" value="skipped" /><Submit className={btnQuiet} pending="Saving">Skip</Submit></ActionForm>
        )}
        {hr && <ActionForm action={deleteTask}><input type="hidden" name="id" value={t.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
      </div>
    </li>
  );
}

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: hrFlag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const hr = hrFlag === true;
  if (!hr && !ctx.employeeId) redirect("/home");

  const focus = hr && sp.e && /^\d+$/.test(sp.e) ? Number(sp.e) : null;
  const { data } = await db.from("onboarding_task").select("*").eq("org_id", ctx.org.id).order("sort").limit(2000);
  const tasks = (data ?? []) as Task[];
  const mine = tasks.filter((t) => t.employee_id === ctx.employeeId);
  const toDo = tasks.filter((t) => t.assignee_employee_id === ctx.employeeId && t.employee_id !== ctx.employeeId && t.status === "pending");

  const ids = [...new Set(tasks.map((t) => t.employee_id))];
  const { data: emps } = ids.length ? await db.from("employee").select("id, full_name, code, date_of_joining").in("id", ids) : { data: [] };
  const who = new Map<number, { full_name: string; code: string; date_of_joining: string | null }>((emps ?? []).map((e: { id: number; full_name: string; code: string; date_of_joining: string | null }) => [e.id, e]));

  const byEmp = new Map<number, Task[]>();
  if (hr) for (const t of tasks) byEmp.set(t.employee_id, [...(byEmp.get(t.employee_id) ?? []), t]);
  const people = [...byEmp.entries()].map(([id, list]) => ({ id, list, open: list.filter((t) => t.status === "pending").length })).sort((a, b) => b.open - a.open);

  let templates: { id: number; name: string }[] = [];
  let everyone: { id: number; full_name: string; code: string; date_of_joining: string | null }[] = [];
  if (hr) {
    const [{ data: tp }, { data: ep }] = await Promise.all([
      db.from("onboarding_template").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
      db.from("employee").select("id, full_name, code, date_of_joining").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500),
    ]);
    templates = tp ?? [];
    everyone = ep ?? [];
  }

  // People who joined in the last 60 days (or join soon) and have no checklist yet come first in the picker.
  const since = new Date(Date.parse(todayIST() + "T00:00:00Z") - 60 * 86400000).toISOString().slice(0, 10);
  const recent = everyone.filter((e) => e.date_of_joining && e.date_of_joining >= since && !byEmp.has(e.id));
  const opt = (e: { id: number; full_name: string; code: string }) => <option key={e.id} value={e.id}>{e.full_name} ({e.code})</option>;

  return (
    <div className="max-w-[920px]">
      <PageHeader title="Onboarding" sub={hr ? "Checklists for new joiners" : "Your joining tasks"}>
        {hr && <Link href="/onboarding/templates" className={btnGhost}>Checklists</Link>}
      </PageHeader>
      <div className="space-y-4">
        {ctx.employeeId && mine.length > 0 && (
          <Section title="My joining tasks" desc="Upload documents in your profile, then mark the task done.">
            <ul className="divide-y divide-cx-line">{mine.map((t) => <TaskRow key={t.id} t={t} can={t.assignee_employee_id === ctx.employeeId || hr} hr={false} />)}</ul>
            <p className="mt-3 text-[13px]"><Link href="/profile" className="text-cx-link hover:underline">Open My profile</Link></p>
          </Section>
        )}
        {toDo.length > 0 && (
          <Section title="Waiting for you" desc="Tasks for new joiners in your team.">
            <div className="space-y-3">
              {toDo.map((t) => (
                <div key={t.id}><p className="text-[12.5px] text-cx-muted">{who.get(t.employee_id)?.full_name}</p><ul><TaskRow t={t} can hr={false} /></ul></div>
              ))}
            </div>
          </Section>
        )}
        {hr && (
          <>
            <Section title="Start a checklist">
              {templates.length ? (
                <ActionForm action={startOnboarding} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <div><label htmlFor="so-e" className={labelCls}>Employee</label>
                    <select id="so-e" name="employee_id" required defaultValue={focus ?? (recent.length === 1 ? recent[0].id : "")} className={inputCls}><option value="" disabled>Choose</option>
                      {recent.length > 0 ? (
                        <>
                          <optgroup label="Joined recently, no checklist yet">{recent.map(opt)}</optgroup>
                          <optgroup label="Everyone">{everyone.map(opt)}</optgroup>
                        </>
                      ) : everyone.map(opt)}
                    </select></div>
                  <div><label htmlFor="so-t" className={labelCls}>Checklist</label>
                    <select id="so-t" name="template_id" required className={inputCls}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                  <Submit className={btnPrimary} pending="Starting">Start</Submit>
                </ActionForm>
              ) : <p className="text-[13.5px] text-cx-muted">No checklist yet. <Link href="/onboarding/templates" className="text-cx-link hover:underline">Make one</Link>, or add the standard templates in Hiring settings.</p>}
            </Section>
            {people.length ? people.map((p) => {
              const e = who.get(p.id);
              return (
                <Section key={p.id} title={e ? `${e.full_name} (${e.code})` : "Employee"}
                  desc={`${p.open} open of ${p.list.length}${e?.date_of_joining ? ` · joined ${fmtDate(e.date_of_joining)}` : ""}`}
                  right={p.open === 0 ? <Status tone="ok">Complete</Status> : undefined}>
                  <ul className="divide-y divide-cx-line">{p.list.map((t) => <TaskRow key={t.id} t={t} can hr />)}</ul>
                  {(focus === p.id) && (
                    <ActionForm action={addTask} reset className="mt-4 grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-[1fr_170px_150px_auto] sm:items-end">
                      <input type="hidden" name="employee_id" value={p.id} />
                      <div><label htmlFor="at-t" className={labelCls}>Add a task</label><input id="at-t" name="title" required maxLength={150} className={inputCls} /></div>
                      <div><label htmlFor="at-r" className={labelCls}>Owner</label><select id="at-r" name="assignee_role" className={inputCls}>{TASK_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                      <div><label htmlFor="at-d" className={labelCls}>Due</label><input id="at-d" name="due_on" type="date" className={inputCls} /></div>
                      <Submit className={btnGhost} pending="Adding">Add</Submit>
                    </ActionForm>
                  )}
                  {focus !== p.id && <p className="mt-3 text-[13px]"><Link href={`/onboarding?e=${p.id}`} className="text-cx-link hover:underline">Add a task</Link></p>}
                </Section>
              );
            }) : <Section><Empty>No one has a checklist yet.</Empty></Section>}
          </>
        )}
        {!hr && !mine.length && !toDo.length && <Section><Empty>You have no onboarding tasks.</Empty></Section>}
      </div>
    </div>
  );
}
