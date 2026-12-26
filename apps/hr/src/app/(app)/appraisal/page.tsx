import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { CYCLE_LABEL, ratingLabel } from "@/lib/recruit";
import { PageHeader, Section, Empty, Status, Table, td, btnGhost } from "@/components/ui";
import { CycleForm } from "./cycle-form";

export const metadata = { title: "Appraisal" };

type Mine = {
  review_id: number; cycle_id: number; name: string; stage: string; scale_max: number; labels: string[] | null; period_start: string; period_end: string;
  self_at: string | null; final: boolean; final_rating: number | null; final_comment: string | null; letter_id: number | null;
};

export default async function Appraisal() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: hrFlag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const hr = hrFlag === true;
  if (!hr && !ctx.employeeId) redirect("/home");

  const [{ data: mineRaw }, { data: cycles }, { data: team }, { data: forms }] = await Promise.all([
    ctx.employeeId ? db.rpc("my_reviews", { p_org: ctx.org.id }) : Promise.resolve({ data: [] }),
    db.from("review_cycle").select("*").eq("org_id", ctx.org.id).order("period_end", { ascending: false }).limit(50),
    ctx.employeeId ? db.from("review").select("id, cycle_id, employee_id, status, self_at, mgr_at, reviewer_id, reviewer2_id").or(`reviewer_id.eq.${ctx.employeeId},reviewer2_id.eq.${ctx.employeeId}`).limit(500) : Promise.resolve({ data: [] }),
    hr ? db.from("appraisal_form").select("id, name").eq("org_id", ctx.org.id).order("name").limit(100) : Promise.resolve({ data: [] }),
  ]);
  const mine = (mineRaw ?? []) as Mine[];
  type Cy = { id: number; name: string; period_start: string; period_end: string; stage: string; scale_max: number; rating_labels: string[] | null; use_reviewer: boolean; calibrate: boolean; staff_category: string | null };
  const cy = (cycles ?? []) as Cy[];
  const cname = new Map(cy.map((c) => [c.id, c]));
  const teamRows = (team ?? []) as { id: number; cycle_id: number; employee_id: number; status: string; self_at: string | null; mgr_at: string | null; reviewer_id: number | null }[];
  const ids = [...new Set(teamRows.map((r) => r.employee_id))];
  const { data: emps } = ids.length ? await db.from("employee").select("id, full_name").in("id", ids) : { data: [] };
  const en = new Map<number, string>((emps ?? []).map((e: { id: number; full_name: string }) => [e.id, e.full_name]));

  return (
    <div className="max-w-[960px]">
      <PageHeader title="Appraisal">{hr && <Link href="/appraisal/forms" className={btnGhost}>Appraisal forms</Link>}</PageHeader>
      <div className="space-y-4">
        {mine.length > 0 && (
          <Section title="My appraisals" flush>
            <Table head={[{ label: "Appraisal" }, { label: "Stage" }, { label: "Result" }, { label: "" }]}>
              {mine.map((m) => (
                <tr key={m.review_id} className="border-t border-cx-line">
                  <td className={td}><span className="font-medium text-cx-text">{m.name}</span><p className="text-[12.5px] text-cx-muted">{fmtDate(m.period_start)} to {fmtDate(m.period_end)}</p></td>
                  <td className={td}>{CYCLE_LABEL[m.stage]}{m.self_at ? ", self review sent" : ""}</td>
                  <td className={td}>{m.final && m.final_rating != null ? `${m.final_rating} of ${m.scale_max} ${ratingLabel(m.labels, m.final_rating) ? `(${ratingLabel(m.labels, m.final_rating)})` : ""}` : m.final ? "Not rated" : ""}</td>
                  <td className={`${td} text-right`}><Link href={`/appraisal/${m.cycle_id}/me`} className={btnGhost}>Open</Link></td>
                </tr>
              ))}
            </Table>
          </Section>
        )}
        {teamRows.length > 0 && (
          <Section title="My team" flush>
            <Table head={[{ label: "Person" }, { label: "Appraisal" }, { label: "Status" }, { label: "" }]}>
              {teamRows.map((r) => (
                <tr key={r.id} className="border-t border-cx-line">
                  <td className={td}>{en.get(r.employee_id) ?? "Staff member"}</td>
                  <td className={td}>{cname.get(r.cycle_id)?.name} <span className="text-cx-muted">({CYCLE_LABEL[cname.get(r.cycle_id)?.stage ?? ""]})</span></td>
                  <td className={td}>{r.status === "final" ? <Status tone="ok">Final</Status> : r.mgr_at ? <Status tone="ok">Reviewed</Status> : r.self_at ? <Status tone="warn">Waiting for you</Status> : <Status tone="off">Self review pending</Status>}</td>
                  <td className={`${td} text-right`}><Link href={`/appraisal/${r.cycle_id}/review/${r.id}`} className={btnGhost}>Open</Link></td>
                </tr>
              ))}
            </Table>
          </Section>
        )}
        {hr && (
          <>
            <Section title="All appraisals" flush>
              {cy.length ? (
                <Table head={[{ label: "Appraisal" }, { label: "Period" }, { label: "Stage" }, { label: "" }]}>
                  {cy.map((c) => (
                    <tr key={c.id} className="border-t border-cx-line">
                      <td className={td}><span className="font-medium text-cx-text">{c.name}</span></td>
                      <td className={td}>{fmtDate(c.period_start)} to {fmtDate(c.period_end)}</td>
                      <td className={td}><Status tone={c.stage === "closed" ? "off" : "ok"}>{CYCLE_LABEL[c.stage]}</Status></td>
                      <td className={`${td} text-right`}><Link href={`/appraisal/${c.id}`} className={btnGhost}>Manage</Link></td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty>No appraisal started yet. Start one below.</Empty>}
            </Section>
            <Section title="Start an appraisal"><CycleForm forms={(forms ?? []) as { id: number; name: string }[]} /></Section>
          </>
        )}
        {!hr && !mine.length && !teamRows.length && <Section><Empty>You have no appraisal right now.</Empty></Section>}
      </div>
    </div>
  );
}
