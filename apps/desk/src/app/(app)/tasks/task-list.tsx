import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, PRIORITY_LABEL } from "@/lib/format";
import { TASK_STATUS_LABEL, TASK_STATUS_TONE, RECUR_LABEL, type TaskRow } from "@/lib/tasks";
import { Section, Empty, Table, td, Status, linkCls } from "@/components/ui";

const EMPTY: Record<string, string> = { mine: "Nothing is waiting for you.", made: "You have not given out any open tasks.", overdue: "Nothing is overdue.", done: "No task was finished in the last 30 days." };

// A list of tasks. The database returns only the tasks this person may open.
export async function TaskList({ view, who }: { view: string; who?: string }) {
  const ctx = await getCtx();
  const { data } = await loose(ctx.db).rpc("task_list", { p_org: ctx.org.id, p_view: view, p_who: who && /^[0-9a-f-]{36}$/i.test(who) ? who : null });
  const rows = (data ?? []) as TaskRow[];
  return (
    <Section flush>
      {rows.length ? (
        <Table head={[{ label: "Task" }, { label: "Given to" }, { label: "Due" }, { label: "Priority" }, { label: "Checklist" }, { label: "Status" }]}>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className={`${td} max-w-[26rem]`}>
                <Link href={`/tasks/${t.id}`} className={`${linkCls} block truncate`}>{t.title}</Link>
                <span className="text-[12.5px] text-cx-muted">{[t.recur ? RECUR_LABEL[t.recur] : null, t.file_no].filter(Boolean).join(", ")}</span>
              </td>
              <td className={td}>{t.assignees.map((a) => a.name).join(", ")}</td>
              <td className={`${td} whitespace-nowrap`}>{t.due_date ? <Status tone={t.overdue ? "bad" : "off"}>{fmtDate(t.due_date)}{t.overdue ? ", overdue" : ""}</Status> : ""}</td>
              <td className={td}>{PRIORITY_LABEL[t.priority] ?? t.priority}</td>
              <td className={`${td} tabular-nums`}>{t.items_total ? `${t.items_done} of ${t.items_total}` : ""}</td>
              <td className={td}><Status tone={TASK_STATUS_TONE[t.status] ?? "off"}>{TASK_STATUS_LABEL[t.status] ?? t.status}</Status></td>
            </tr>
          ))}
        </Table>
      ) : <Empty>{EMPTY[view] ?? "Nothing here."}</Empty>}
    </Section>
  );
}
