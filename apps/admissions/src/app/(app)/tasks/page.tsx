import Link from "next/link";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf } from "@/lib/data";
import { when, isPast } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, btnGhost, btnPrimary, linkCls } from "@/components/ui";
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
      <PageHeader title={all ? "Everyone's tasks" : "My tasks"} sub="Open tasks on enquiries, oldest first. Add a task from the enquiry page; rules in Set-up, Automation add them too.">
        {ctx.isHead && <Link href={all ? "/tasks" : "/tasks?all=1"} className={btnGhost}>{all ? "Only mine" : "Everyone's"}</Link>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Task" }, { label: "Enquiry" }, ...(all ? [{ label: "Counsellor" }] : []), { label: "Due" }, { label: "" }]}>
            {rows.map((t) => (
              <tr key={t.id}>
                <td className={td}>{t.title}{t.made_by_kind === "rule" && <span className="block text-[12.5px] text-cx-muted">Made by a rule</span>}</td>
                <td className={td}><Link href={`/leads/${t.lead_id}`} className={linkCls}>{t.full_name}</Link><span className="block text-[12.5px] text-cx-muted">{t.lead_no}</span></td>
                {all && <td className={td}>{t.owner_id ? names.get(t.owner_id) ?? "Former staff" : "Nobody"}</td>}
                <td className={`${td} whitespace-nowrap ${isPast(t.due_at) ? "text-cx-bad" : ""}`}>{when(t.due_at)}</td>
                <td className={`${td} text-right`}>
                  <ActionForm action={doneTask}><input type="hidden" name="task" value={t.id} /><Submit className={btnPrimary} pending="Saving">Done</Submit></ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No open tasks.</Empty>}
      </Section>
    </div>
  );
}
