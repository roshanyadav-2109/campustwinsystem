import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, Status, td, linkCls, inputBase, btnGhost, btnPrimary } from "@/components/ui";
import { pickYear, yearLabel, yearRange, yearOf, today, timeText, meetingState, type MeetingRow, type MeetingCommittee } from "@/lib/meetings";

import { Tabs } from "@/components/tabs";

export const metadata = { title: "Meetings" };
export const dynamic = "force-dynamic";

export default async function Meetings({ searchParams }: { searchParams: Promise<{ year?: string; committee?: string }> }) {
  const ctx = await requireSetUp();
  const sp = await searchParams;
  const year = pickYear(sp.year);
  const committee = /^\d+$/.test(sp.committee ?? "") ? Number(sp.committee) : null;
  const { from, to } = yearRange(year);
  const l = loose(ctx.db);
  const [{ data }, { data: cs }, { data: first }] = await Promise.all([
    l.rpc("meeting_list", { p_org: ctx.org.id, p_from: from, p_to: to, p_committee: committee }),
    l.rpc("meeting_committees", { p_org: ctx.org.id }),
    l.from("meeting").select("held_on").eq("org_id", ctx.org.id).order("held_on").limit(1).maybeSingle(),
  ]);
  const rows = (data ?? []) as MeetingRow[];
  const committees = (cs ?? []) as MeetingCommittee[];
  const now = yearOf(today());
  const start = first?.held_on ? Math.min(yearOf(String(first.held_on)), now) : now;
  const years = Array.from({ length: now + 2 - start }, (_, i) => now + 1 - i);
  const query = `year=${year}${committee ? `&committee=${committee}` : ""}`;

  return (
    <div>
      <PageHeader title="Meetings">
        <a href={`/api/meeting-register?${query}`} target="_blank" rel="noopener" className={btnGhost}>Print the year</a>
        {committees.some((c) => c.can_call) && <Link href="/meetings/new" className={btnPrimary}>Call a meeting</Link>}
      </PageHeader>
      <Tabs items={[{ href: "/meetings", label: "Meetings" }, { href: "/committees", label: "Members" }]} />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-2">
        <select name="year" defaultValue={year} aria-label="Year" className={inputBase}>{years.map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}</select>
        <select name="committee" defaultValue={committee ?? ""} aria-label="Committee" className={inputBase}>
          <option value="">All committees</option>
          {committees.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Date" }, { label: "Meeting" }, { label: "Committee" }, { label: "Present" }, { label: "Actions done" }, { label: "Status" }]}>
            {rows.map((m) => {
              const s = meetingState(m);
              return (
                <tr key={m.id}>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(m.held_on)}<span className="block text-[12.5px] text-cx-muted">{timeText(m.starts_at)}</span></td>
                  <td className={`${td} max-w-[22rem]`}><Link href={`/meetings/${m.id}`} className={`${linkCls} block truncate`}>{m.title}</Link>{m.confidential && <span className="text-[12.5px] text-cx-muted">Confidential</span>}</td>
                  <td className={td}>{m.committee}</td>
                  <td className={`${td} whitespace-nowrap`}>{m.recorded ? <Status tone={m.present >= m.quorum ? "ok" : "bad"}>{m.present} of {m.members}</Status> : ""}</td>
                  <td className={`${td} tabular-nums`}>{m.actions ? `${m.actions_done} of ${m.actions}` : ""}</td>
                  <td className={td}><Status tone={s.tone}>{s.label}</Status></td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No meetings in {yearLabel(year)}. {committees.some((c) => c.can_call) && <Link href="/meetings/new" className={linkCls}>Call a meeting</Link>}</Empty>}
      </Section>
    </div>
  );
}
