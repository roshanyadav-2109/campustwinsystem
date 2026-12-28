import Link from "next/link";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf } from "@/lib/data";
import { when, isPast } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, tdHide, btnGhost } from "@/components/ui";
import { Staff, Student } from "@/components/people";
import { ActionForm, Submit } from "@/components/action-form";
import { doneTask } from "./actions";

export const metadata = { title: "My tasks" };
export const dynamic = "force-dynamic";

type T = { id: number; lead_id: number; lead_no: string; full_name: string; title: string; due_at: string; owner_id: string | null; made_by_kind: string };

// Open tasks: the signed-in counsellor's own, or everyone's for a head.
export default async function Tasks({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const ctx = await requireCounsellor();
  const all = ctx.isHead && (await searchParams).all === "1";
  const [{ data }, people] = await Promise.all([loose(ctx.db).rpc("my_tasks", { p_org: ctx.org.id, p_all: all }), all ? peopleOf(ctx) : Promise.resolve([])]);
  const rows = (data ?? []) as T[];
  const names = new Map(people.map((p) => [p.user_id, p.name]));
  return (
    <div>
      <PageHeader title={all ? "Everyone's tasks" : "Tasks"}>
        {ctx.isHead && <Link href={all ? "/tasks" : "/tasks?all=1"} className={btnGhost}>{all ? "Only mine" : "Everyone's"}</Link>}
      </PageHeader>
      <Section className="pt-4" flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Task" }, ...(all ? [{ label: "Counsellor", hide: true }] : []), { label: "Due", hide: true }, { label: <span className="sr-only">Done</span>, right: true }]}>
            {rows.map((t) => (
              <tr key={t.id}>
                <td className={td}><Student href={`/leads/${t.lead_id}`} name={t.full_name} small={t.lead_no} /></td>
                <td className={td}>{t.title}<span className={`block text-[12.5px] md:hidden ${isPast(t.due_at) ? "text-cx-bad" : "text-cx-muted"}`}>{when(t.due_at)}</span></td>
                {all && <td className={tdHide}><Staff name={t.owner_id ? names.get(t.owner_id) ?? "Former staff" : null} /></td>}
                <td className={`${tdHide} whitespace-nowrap ${isPast(t.due_at) ? "text-cx-bad" : ""}`}>{when(t.due_at)}</td>
                <td className={`${td} text-right`}><ActionForm action={doneTask} className="inline-block"><input type="hidden" name="task" value={t.id} /><Submit className={btnGhost} pending="Saving">Done</Submit></ActionForm></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No open tasks</Empty>}
      </Section>
    </div>
  );
}
