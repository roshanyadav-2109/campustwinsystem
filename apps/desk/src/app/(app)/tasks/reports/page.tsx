import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";
import type { TaskReport } from "@/lib/tasks";
import { Section, Empty, Table, td, Kpi, kpiStrip, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Task reports" };
export const dynamic = "force-dynamic";

const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Tasks whose due date falls in the period: how many were done on time, and who has tasks past their date.
export default async function TaskReports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireSetUp();
  const to = DAY.test(sp.to ?? "") ? sp.to! : todayIST();
  const from = DAY.test(sp.from ?? "") ? sp.from! : addDays(to, -29);
  const { data, error } = await loose(ctx.db).rpc("task_report", { p_org: ctx.org.id, p_from: from, p_to: to });
  if (error || !data) return <Section><p className="text-[13.5px] text-cx-text-2">{error && /period/i.test(error.message) ? "Choose a period of up to about two years." : "Task reports are for team leads, desk admins and viewers."}</p></Section>;
  const r = data as TaskReport;
  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-center gap-2">
        <label className="text-[13px] text-cx-text-2">Due from <input name="from" type="date" defaultValue={from} className={inputBase} /></label>
        <label className="text-[13px] text-cx-text-2">to <input name="to" type="date" defaultValue={to} className={inputBase} /></label>
        <button className={btnGhost}>Show</button>
        <Link href={`/api/tasks-export?from=${from}&to=${to}`} className={`${linkCls} ml-auto text-[13px]`}>Download CSV</Link>
      </form>
      <div className={kpiStrip + " !mb-0"}>
        <Kpi label="Done on time" value={r.on_time_pct === null ? "No data" : `${r.on_time_pct}%`} sub="of tasks done or past their date" />
        <Kpi label="Tasks due" value={r.due} />
        <Kpi label="Done on time" value={r.on_time} />
        <Kpi label="Done late" value={r.late} />
        <Kpi label="Overdue, not done" value={r.overdue_open} href="/tasks/overdue" />
      </div>
      <Section title="By person" desc="A task given to two people counts for each of them." flush>
        {r.by_person.length ? (
          <Table head={[{ label: "Person" }, { label: "Due", right: true }, { label: "Done", right: true }, { label: "On time", right: true }, { label: "Late", right: true }, { label: "Overdue, not done", right: true }, { label: "On time %", right: true }]}>
            {r.by_person.map((p) => (
              <tr key={p.user_id}>
                <td className={td}>{p.name}</td>
                {[p.due, p.done, p.on_time, p.late, p.overdue_open].map((x, i) => <td key={i} className={`${td} text-right tabular-nums`}>{x}</td>)}
                <td className={`${td} text-right tabular-nums`}>{p.on_time_pct === null ? "" : `${p.on_time_pct}%`}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No task has a due date in this period.</Empty>}
      </Section>
    </div>
  );
}
