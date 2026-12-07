import { requireWorker } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";
import { PRIORITY_LABEL } from "@/lib/format";
import { RECUR } from "@/lib/tasks";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createTask } from "../actions";

export const metadata = { title: "New task" };
export const dynamic = "force-dynamic";

export default async function NewTask({ searchParams }: { searchParams: Promise<{ file?: string; ticket?: string }> }) {
  const ctx = await requireWorker();
  const sp = await searchParams;
  const l = loose(ctx.db);
  const fileId = /^\d+$/.test(sp.file ?? "") ? Number(sp.file) : null;
  const ticketId = /^\d+$/.test(sp.ticket ?? "") ? Number(sp.ticket) : null;
  const [agents, file, ticket] = await Promise.all([
    agentMap(ctx.db, ctx.org.id),
    fileId ? l.from("eo_file").select("id, file_no, subject").eq("org_id", ctx.org.id).eq("id", fileId).maybeSingle() : Promise.resolve({ data: null }),
    ticketId ? l.from("ticket").select("id, ref, subject").eq("org_id", ctx.org.id).eq("id", ticketId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const lead = ctx.isAdmin || ctx.isLead;
  const people = lead ? agents.list : agents.list.filter((a) => a.id === ctx.userId);
  const f = file.data as { id: number; file_no: string; subject: string } | null;
  const t = ticket.data as { id: number; ref: string; subject: string } | null;
  return (
    <Section title="New task" desc={lead ? "Give it to one or more people on the team." : "You can give a task to yourself. Team leads give tasks to others."}>
      <ActionForm action={createTask} className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><label htmlFor="title" className={labelCls}>Title</label><input id="title" name="title" required maxLength={200} className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="description" className={labelCls}>Description (optional)</label><textarea id="description" name="description" rows={3} maxLength={4000} className={inputCls} /></div>
        <div><label htmlFor="due_date" className={labelCls}>Due date</label><input id="due_date" name="due_date" type="date" className={inputCls} /></div>
        <div><label htmlFor="priority" className={labelCls}>Priority</label>
          <select id="priority" name="priority" defaultValue="normal" className={inputCls}>{["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></div>
        <div><label htmlFor="recur" className={labelCls}>Repeat (needs a due date)</label>
          <select id="recur" name="recur" defaultValue="" className={inputCls}>{RECUR.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label htmlFor="recur_until" className={labelCls}>Repeat until (optional)</label><input id="recur_until" name="recur_until" type="date" className={inputCls} /></div>
        <fieldset className="sm:col-span-2">
          <legend className={labelCls}>Given to</legend>
          <input type="hidden" name="assignee_present" value="1" />
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {people.map((a) => <label key={a.id} className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="assignee" value={a.id} defaultChecked={a.id === ctx.userId} className="accent-cx-text" />{a.name}{a.id === ctx.userId ? " (you)" : ""}</label>)}
          </div>
        </fieldset>
        <div className="sm:col-span-2"><label htmlFor="items" className={labelCls}>Checklist (one item per line, optional)</label><textarea id="items" name="items" rows={3} className={inputCls} /></div>
        <div className="sm:col-span-2">
          {f ? <><input type="hidden" name="file" value={f.id} /><p className="text-[13.5px] text-cx-text-2">Linked file: {f.file_no}, {f.subject}</p></> : null}
          {t ? <><input type="hidden" name="ticket" value={t.id} /><p className="text-[13.5px] text-cx-text-2">Linked request: {t.ref}, {t.subject}</p></> : null}
          {!t && <div className="mt-2"><label htmlFor="request_ref" className={labelCls}>Linked request (reference number, optional)</label><input id="request_ref" name="request_ref" maxLength={40} className={inputCls} /></div>}
        </div>
        <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Creating">Create task</Submit></div>
      </ActionForm>
    </Section>
  );
}
