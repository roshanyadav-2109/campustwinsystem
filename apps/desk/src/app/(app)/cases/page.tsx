import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, linkCls } from "@/components/ui";

export const metadata = { title: "Cases" };
export const dynamic = "force-dynamic";

type Row = { id: number; number: number; ref: string | null; subject: string; status: string; confidential: boolean; created_at: string };
type Stage = { ticket_id: number; step_name: string; due_at: string | null; overdue_at: string | null; completed_at: string | null };

export default async function Cases() {
  const { db, org, isAdmin } = await requireSetUp();
  const l = loose(db);
  // Row security returns only the cases this person may see. Confidential cases of others are only counted.
  const { data: rows } = await l.from("ticket").select("id, number, ref, subject, status, confidential, created_at").eq("org_id", org.id).not("workflow_id", "is", null).order("created_at", { ascending: false }).limit(100);
  const list = (rows ?? []) as Row[];
  const ids = list.map((r) => r.id);
  const { data: st } = ids.length ? await l.from("ticket_stage").select("ticket_id, step_name, due_at, overdue_at, completed_at").in("ticket_id", ids).is("completed_at", null) : { data: [] };
  const stage = new Map(((st ?? []) as Stage[]).map((s) => [s.ticket_id, s]));
  const { data: counts } = await l.rpc("hidden_case_counts", { p_org: org.id });
  const open = list.filter((r) => r.status !== "closed");
  const shut = list.filter((r) => r.status === "closed");

  return (
    <div>
      <PageHeader title="Cases" sub="Statutory grievances and confidential cases you are on." />
      {counts && Number(counts.hidden) > 0 && (
        <p className="mb-4 rounded-md border border-cx-line bg-cx-raised px-4 py-2.5 text-[13.5px] text-cx-text-2">
          {counts.hidden} confidential case{Number(counts.hidden) === 1 ? " is" : "s are"} open that you are not named on. Their details stay with the case team.
          {Number(counts.unrouted) > 0 && isAdmin && <> {counts.unrouted} not yet sent to a committee: <Link href="/cases/unrouted" className={linkCls}>send them</Link>.</>}
        </p>
      )}
      <Section title="Open" flush>
        {open.length ? (
          <Table head={[{ label: "Case" }, { label: "Stage" }, { label: "Due" }, { label: "Opened" }]}>
            {open.map((r) => {
              const s = stage.get(r.id);
              return (
                <tr key={r.id} className="border-b border-cx-line last:border-0">
                  <td className={td}><Link href={`/cases/${r.id}`} className={linkCls}>{r.subject}</Link><span className="ml-2 text-[12.5px] text-cx-muted">{r.ref ?? `#${r.number}`}{r.confidential ? ", confidential" : ""}</span></td>
                  <td className={td}>{s?.step_name ?? ""}</td>
                  <td className={td}>{s?.due_at ? <Status tone={s.overdue_at ? "bad" : "ok"}>{fmtDate(s.due_at)}{s.overdue_at ? ", overdue" : ""}</Status> : ""}</td>
                  <td className={td}>{fmtWhen(r.created_at)}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No open cases.</Empty>}
      </Section>
      {shut.length > 0 && (
        <div className="mt-4"><Section title="Closed" flush>
          <Table head={[{ label: "Case" }, { label: "Opened" }]}>
            {shut.map((r) => (
              <tr key={r.id} className="border-b border-cx-line last:border-0">
                <td className={td}><Link href={`/cases/${r.id}`} className={linkCls}>{r.subject}</Link><span className="ml-2 text-[12.5px] text-cx-muted">{r.ref ?? `#${r.number}`}</span></td>
                <td className={td}>{fmtWhen(r.created_at)}</td>
              </tr>
            ))}
          </Table>
        </Section></div>
      )}
    </div>
  );
}
