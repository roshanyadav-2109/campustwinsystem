import Link from "next/link";
import { getCtx } from "@/lib/context";
import { todayIST, fmtDate } from "@/lib/format";
import { daysBetween, dow, monthEnd, monthLabel, monthStart, shiftMonth } from "@/lib/time";
import { PageHeader, Section, Empty, btnGhost } from "@/components/ui";
import { TimeTabs, LEAVE_TABS } from "@/components/time-nav";

export const metadata = { title: "Team calendar" };

export default async function TeamCalendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { db, org, isAdmin, isManager } = await getCtx();
  const today = todayIST();
  const m1 = monthStart((await searchParams).month, today);
  const m2 = monthEnd(m1);
  const days = daysBetween(m1, m2);

  const [leave, away, hol, people] = await Promise.all([
    db.rpc("team_leave", { p_org: org.id, p_from: m1, p_to: m2 }),
    db.rpc("away_today", { p_org: org.id }),
    db.from("holiday").select("day, name").eq("org_id", org.id).gte("day", m1).lte("day", m2),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).neq("status", "left").order("full_name").limit(300),
  ]);
  const cell = new Map<string, { code: string; status: string; fraction: number }>();
  for (const r of leave.data ?? []) cell.set(`${r.employee_id}|${r.day}`, { code: r.leave_code, status: r.status, fraction: Number(r.fraction) });
  const holiday = new Map((hol.data ?? []).map((h) => [h.day, h.name]));
  // Only people the caller approves for, or themselves, are in the leave rows; list them all, so gaps are visible.
  const withLeave = new Set((leave.data ?? []).map((r) => r.employee_id));
  const shown = (people.data ?? []).filter((p) => withLeave.has(p.id));
  const quiet = (isAdmin || isManager ? (people.data ?? []).length : withLeave.size) - shown.length;
  const awayList = away.data ?? [];

  return (
    <div>
      <PageHeader title="Team calendar" sub={monthLabel(m1)}>
        <Link href={`/leave/team?month=${shiftMonth(m1, -1).slice(0, 7)}`} className={btnGhost}>Earlier</Link>
        <Link href={`/leave/team?month=${shiftMonth(m1, 1).slice(0, 7)}`} className={btnGhost}>Later</Link>
      </PageHeader>
      {isAdmin && <TimeTabs items={LEAVE_TABS} current="/leave/team" />}

      <div className="mb-4">
        <Section title="Away today" desc={awayList.length ? `${awayList.length} on approved leave on ${fmtDate(today)}` : `Nobody is on approved leave on ${fmtDate(today)}.`}>
          {awayList.length > 0 && (
            <p className="text-[13.5px] text-cx-text-2">
              {awayList.map((a) => `${a.full_name}${Number(a.fraction) < 1 ? " (half day)" : ""}`).join(", ")}
            </p>
          )}
        </Section>
      </div>

      <Section flush>
        {shown.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-cx-line">
                  <th scope="col" className="sticky left-0 z-10 min-w-[160px] bg-cx-card px-3 py-2 text-left font-medium text-cx-muted">Employee</th>
                  {days.map((d) => (
                    <th key={d} scope="col" title={holiday.get(d)} className={`min-w-[26px] px-0.5 py-2 text-center font-normal tabular-nums ${d === today ? "bg-cx-sel text-cx-text" : holiday.has(d) || dow(d) === 0 ? "bg-cx-side text-cx-faint" : "text-cx-muted"}`}>
                      {Number(d.slice(8))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-cx-line">
                {shown.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="sticky left-0 z-10 bg-cx-card px-3 py-1.5 text-left font-normal text-cx-text"><span className="block max-w-[200px] truncate">{p.full_name}</span></th>
                    {days.map((d) => {
                      const c = cell.get(`${p.id}|${d}`);
                      return (
                        <td key={d} className={`px-0.5 py-1 text-center ${holiday.has(d) || dow(d) === 0 ? "bg-cx-side" : ""}`}>
                          {c && (
                            <span title={`${c.code}${c.status === "pending" ? ", waiting for approval" : ""}`}
                              className={`inline-block min-w-[22px] rounded px-0.5 text-[11px] font-medium ${c.status === "approved" ? "bg-cx-text text-white" : "border border-cx-line-strong text-cx-text-2"}`}>
                              {c.code.slice(0, 2)}{c.fraction < 1 ? "½" : ""}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nobody on your team has leave this month.</Empty>}
      </Section>
      <p className="mt-3 text-[12.5px] text-cx-muted">{quiet > 0 ? `${quiet} other ${quiet === 1 ? "person has" : "people have"} no leave this month. ` : ""}Dark = approved leave, outlined = waiting for approval. Shaded columns are Sundays and holidays.</p>
    </div>
  );
}
