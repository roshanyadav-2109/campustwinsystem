import { Who } from "@/components/who";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { SEP_KIND, SEP_STATUS, FF_STATUS, sepKindLabel, type SepRow } from "@/lib/flow";
import { PageHeader, Section, Empty, Status, Table, td, tdHide, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/require-when";
import { startSeparation, submitResignation, withdrawSeparation } from "./actions";

export const metadata = { title: "Leaving" };
export const dynamic = "force-dynamic";

type Mine = SepRow & { clearance: { department: string; item: string; status: string }[] };
const tone = (s: string): "ok" | "warn" | "bad" | "off" => (s === "accepted" ? "warn" : s === "completed" ? "ok" : s === "rejected" ? "bad" : s === "submitted" ? "warn" : "off");

export default async function Exits() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const org = ctx.org.id;
  const hr = ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec");
  const payroll = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head") || ctx.roles.includes("accounts");
  if (!hr && !payroll && !ctx.employeeId) redirect("/home");
  const [list, mine, people] = await Promise.all([
    hr || payroll ? db.rpc("separations_list", { p_org: org }) : Promise.resolve({ data: [] }),
    ctx.employeeId ? db.rpc("my_separation", { p_org: org }) : Promise.resolve({ data: null }),
    hr ? db.from("employee").select("id, full_name, code").eq("org_id", org).neq("status", "left").order("full_name").limit(1500) : Promise.resolve({ data: [] }),
  ]);
  const rows = (list.data ?? []) as SepRow[];
  const my = mine.data as Mine | null;
  const today = todayIST();

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Leaving">
        {hr && <Link href="/exits/setup" className="text-[13px] font-medium text-cx-link hover:underline">No-dues list</Link>}
      </PageHeader>

      {ctx.employeeId && (
        <Section title="Leaving my job">
          {my ? (
            <div className="space-y-2 text-[13.5px] text-cx-text-2">
              <p><Status tone={tone(my.status)}>{SEP_STATUS[my.status] ?? my.status}</Status></p>
              <p>Handed in on {fmtDate(my.resignation_date)}. Notice period {my.notice_days} days.{my.last_working_day ? ` Last working day: ${fmtDate(my.last_working_day)}.` : my.requested_last_day ? ` You asked for ${fmtDate(my.requested_last_day)}.` : ""}</p>
              {my.notice_shortfall > 0 && my.notice_action === "recover" && <p>Your notice falls {my.notice_shortfall} day(s) short; the pay for those days is recovered in your final settlement.</p>}
              {my.clearance.length > 0 && (
                <ul className="list-disc pl-5">{my.clearance.map((c, i) => <li key={i}>{c.department}: {c.item} <span className="text-cx-faint">({c.status === "cleared" ? "signed off" : c.status === "pending" ? "pending" : "not applicable"})</span></li>)}</ul>
              )}
              {my.status === "submitted" && my.initiated_by === "employee" && <ActionForm action={withdrawSeparation}><input type="hidden" name="id" value={my.id} /><Submit className={btnGhost} pending="Working">I want to stay</Submit></ActionForm>}
            </div>
          ) : (
            <ActionForm action={submitResignation} className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2"><label className={labelCls}>Why are you leaving?</label><input name="reason" required minLength={3} maxLength={500} className={inputCls} /></div>
              <div><label className={labelCls}>Last day you would like (optional)</label><input name="last_day" type="date" min={today} className={inputCls} /></div>
              <div className="sm:col-span-3"><p className="mb-2 text-[12.5px] text-cx-muted">HR will confirm your last working day.</p><Submit className={btnGhost} pending="Sending">I want to leave this job</Submit></div>
            </ActionForm>
          )}
        </Section>
      )}

      {(hr || payroll) && (
        <Section title="Staff leaving" flush>
          {rows.length ? (
            <Table head={[{ label: "Person" }, { label: "ID no.", hide: true }, { label: "Kind" }, { label: "Last working day" }, { label: "Status" }, { label: "No dues" }, { label: "Final payment" }]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><Who id={r.code} name={r.employee} href={`/exits/${r.id}`} /></td><td className={tdHide}>{r.code}</td>
                  <td className={td}>{sepKindLabel(r.kind)}</td>
                  <td className={td}>{r.last_working_day ? fmtDate(r.last_working_day) : "Not set"}</td>
                  <td className={td}><Status tone={tone(r.status)}>{SEP_STATUS[r.status] ?? r.status}</Status></td>
                  <td className={td}>{r.clearance_total ? `${r.clearance_total - r.clearance_open} of ${r.clearance_total}` : ""}</td>
                  <td className={td}>{r.status === "completed" && payroll ? <Link href={`/settlement/${r.id}`} className={linkCls}>{FF_STATUS[r.ff_status ?? "not_started"] ?? r.ff_status}</Link> : ""}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Nobody is leaving.</Empty>}
        </Section>
      )}

      {hr && (
        <Section title="Record someone leaving" desc="For a resignation on paper, retirement, end of contract, termination or death.">
          <ActionForm action={startSeparation} className="grid gap-3 sm:grid-cols-3" reset>
            <div><label className={labelCls}>Person</label>
              <select required name="employee" className={inputCls}><option value="">Choose</option>{((people.data ?? []) as { id: number; full_name: string; code: string }[]).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}</select></div>
            <div><label className={labelCls}>Kind</label><select required name="kind" className={inputCls}>{SEP_KIND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label className={labelCls}>Notice given on</label><input required name="notice_date" type="date" max={today} defaultValue={today} className={inputCls} /></div>
            <div><label className={labelCls}>Last working day</label><input required name="last_day" type="date" className={inputCls} /></div>
            <div><label className={labelCls}>If the notice is short</label><select name="notice_action" className={inputCls}><option value="">Not applicable</option><option value="recover">Recover the notice pay</option><option value="waive">Remove it (HR Head)</option></select></div>
            <RequireWhen field="notice_action" values={["waive"]}><label className={labelCls}>Reason for waiving</label><input name="waiver_reason" data-req maxLength={300} className={inputCls} /></RequireWhen>
            <div className="sm:col-span-3"><label className={labelCls}>Reason</label><input name="reason" maxLength={500} className={inputCls} /></div>
            <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Record</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
