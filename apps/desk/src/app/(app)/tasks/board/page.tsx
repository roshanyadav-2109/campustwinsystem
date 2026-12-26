import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";
import { fmtDate } from "@/lib/format";
import { TASK_STATUS, type TaskRow } from "@/lib/tasks";
import { Section, Empty, inputBase, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setStatus } from "../actions";

export const metadata = { title: "Tasks, whole team" };
export const dynamic = "force-dynamic";

// Four columns by status; everything not done, and what was finished in the last two weeks. Filter by person.
export default async function Board({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const who = /^[0-9a-f-]{36}$/i.test(sp.who ?? "") ? sp.who! : null;
  const [{ data }, agents] = await Promise.all([loose(ctx.db).rpc("task_list", { p_org: ctx.org.id, p_view: "team", p_who: who }), agentMap(ctx.db, ctx.org.id)]);
  const rows = (data ?? []) as TaskRow[];
  return (
    <div className="space-y-3">
      <form className="flex items-center gap-2">
        <select name="who" defaultValue={who ?? ""} aria-label="Person" className={inputBase}><option value="">Everyone</option>{agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <button className={btnGhost}>Show</button>
      </form>
      <div className="grid gap-3 lg:grid-cols-4">
        {TASK_STATUS.map(([key, label]) => {
          const col = rows.filter((t) => t.status === key);
          return (
            <Section key={key} title={`${label} (${col.length})`} flush>
              {col.length ? (
                <ul className="divide-y divide-cx-line">
                  {col.map((t) => (
                    <li key={t.id} className="space-y-1.5 px-4 py-3 text-[13.5px]">
                      <Link href={`/tasks/${t.id}`} className="block font-medium text-cx-text hover:underline">{t.title}</Link>
                      <p className="text-[12.5px] text-cx-muted">{t.assignees.map((a) => a.name).join(", ") || "Nobody"}</p>
                      {t.due_date && <Status tone={t.overdue ? "bad" : "off"}>{fmtDate(t.due_date)}{t.overdue ? ", overdue" : ""}</Status>}
                      <ActionForm action={setStatus} className="flex gap-2">
                        <input type="hidden" name="task" value={t.id} />
                        <select name="status" defaultValue={t.status} aria-label="Move to" className={`${inputBase} w-full`}>{TASK_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                        <Submit className={btnGhost}>Move</Submit>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              ) : <Empty>No tasks</Empty>}
            </Section>
          );
        })}
      </div>
    </div>
  );
}
