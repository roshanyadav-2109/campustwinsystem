import Link from "next/link";
import { hostelScope, fmtWhen, PASS_STATUS } from "@/lib/hostel/data";
import { todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { approvePasses, issuePass, passStep, setParentGate } from "../actions";
import { TickBar } from "@/components/tick-bar";
import { HostelFrame, Hidden, NoHostel } from "../parts";

export const metadata = { title: "Hostel passes" };

type Pass = { id: number; student_id: number; student_name: string; room: string | null; kind: string; reason: string; out_at: string; back_by: string;
  status: string; decision_note: string | null; left_at: string | null; returned_at: string | null; late_minutes: number | null; can_act: boolean };
type Resident = { student_id: number; student_name: string; room: string };

const VIEWS = [["open", "Open"], ["late", "Late"], ["recent", "Last 30 days"]] as const;
const late = (m: number | null) => (m && m > 0 ? (m >= 120 ? `${Math.round(m / 60)} h late` : `${m} min late`) : "");

// Hosteller gate passes: families ask in CampusTwin; hostel staff approve, mark out and back (or the desk does it on a scan).
export default async function Passes({ searchParams }: { searchParams: Promise<{ h?: string; b?: string; v?: string }> }) {
  const sp = await searchParams;
  const s = await hostelScope(sp);
  if (!s.hostel) return <><PageHeader title="Passes" /><NoHostel /></>;
  const view = VIEWS.some(([k]) => k === sp.v) ? sp.v! : "open";
  const [{ data }, { data: res }] = await Promise.all([
    s.ldb.rpc("ops_hostel_passes", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_view: view }),
    s.canAct ? s.ldb.rpc("ops_hostel_roll_sheet", { p_hostel: s.hostel.hostel_id, p_block: s.block, p_day: todayIST() }) : Promise.resolve({ data: [] }),
  ]);
  const passes = (data ?? []) as Pass[];
  // passes still waiting for a parent's OK, and (colleges) what this hostel does about parents
  const waitingIds = passes.filter((p) => p.status === "pending").map((p) => p.id);
  const [{ data: flags }, { data: gate }] = await Promise.all([
    waitingIds.length ? s.ldb.schema("ops").from("hostel_pass").select("id").in("id", waitingIds).eq("needs_parent", true).is("parent_ok_at", null) : Promise.resolve({ data: [] }),
    s.ctx.school.higherEd ? s.ldb.rpc("ops_hostel_parent_gate", { p_hostel: s.hostel.hostel_id }) : Promise.resolve({ data: null }),
  ]);
  const parent = new Set(((flags ?? []) as { id: number }[]).map((x) => x.id));
  const residents = (res ?? []) as Resident[];
  // waiting passes this warden may decide, for approving many at once (declines still go one by one, with a reason)
  const bulk = s.canAct ? passes.filter((p) => p.status === "pending" && p.can_act && !parent.has(p.id)) : [];
  const { nowIst, backIst } = passTimes();
  return (
    <>
      <PageHeader title="Passes" sub="Outings and home visits. Families are told at each step." />
      <HostelFrame s={s} at="/passes" />
      <div className="mb-3 flex gap-1.5 text-[13px]">
        {VIEWS.map(([k, l]) => <Link key={k} href={`/hostel/passes${s.qs}&v=${k}`} className={`rounded-md px-2.5 py-1 ${view === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
        {bulk.length > 1 && (
          <div className="rounded-[10px] border border-cx-line bg-cx-card">
            <ActionForm action={approvePasses}>
              <p className="border-b border-cx-line px-5 py-3 text-[14px] font-medium text-cx-text">Waiting for approval ({bulk.length})</p>
              <ul className="divide-y divide-cx-line">
                {bulk.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-5 py-2.5 text-[13.5px] hover:bg-cx-raised">
                      <input type="checkbox" name="pass" value={p.id} defaultChecked className="h-4 w-4" />
                      <span className="min-w-0 flex-1"><span className="font-medium text-cx-text">{p.student_name}</span> <span className="text-cx-muted">· {p.kind === "home" ? "Home visit" : "Outing"} · {fmtWhen(p.out_at)} to {fmtWhen(p.back_by)}</span>
                        <span className="block truncate text-[12.5px] text-cx-muted">{p.reason}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
              <TickBar name="pass" text="{n} ticked" all="Tick all" none="Untick all">
                <Submit className={btnPrimary} pending="Approving">Approve the ticked</Submit>
              </TickBar>
            </ActionForm>
          </div>
        )}
        <Section flush>
          {passes.length ? (
            <Table head={[{ label: "Student" }, { label: "Pass" }, { label: "When" }, { label: "Status" }, { label: "" }]}>
              {passes.map((p) => (
                <tr key={p.id}>
                  <td className={td}><span className="font-medium text-cx-text">{p.student_name}</span>{p.room && <span className="block text-[12.5px] text-cx-muted">{p.room}</span>}</td>
                  <td className={td}>{p.kind === "home" ? "Home visit" : "Outing"}<span className="block max-w-56 truncate text-[12.5px] text-cx-muted" title={p.reason}>{p.reason}</span></td>
                  <td className={`${td} whitespace-nowrap text-[13px]`}>{fmtWhen(p.out_at)}<span className="block text-cx-muted">back by {fmtWhen(p.back_by)}</span></td>
                  <td className={td}>
                    <Status tone={p.status === "pending" ? "warn" : p.late_minutes && p.late_minutes > 0 ? "bad" : p.status === "declined" || p.status === "cancelled" ? "off" : "ok"}>{parent.has(p.id) ? "Waiting for parent" : PASS_STATUS[p.status] ?? p.status}</Status>
                    {late(p.late_minutes) && <span className="block text-[12.5px] text-cx-bad">{late(p.late_minutes)}</span>}
                    {p.left_at && <span className="block text-[12px] text-cx-muted">left {fmtWhen(p.left_at)}{p.returned_at ? `, back ${fmtWhen(p.returned_at)}` : ""}</span>}
                    {p.decision_note && <span className="block max-w-48 truncate text-[12px] text-cx-muted" title={p.decision_note}>{p.decision_note}</span>}
                  </td>
                  <td className={`${td} text-right`}>{s.canAct && p.can_act && <PassButtons p={p} parent={parent.has(p.id)} />}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>{view === "open" ? "No open passes." : view === "late" ? "Nobody is late." : "No passes in the last 30 days."}</Empty>}
        </Section>
        </div>
        {s.canAct && (
          <Section title="Give a pass" desc="Already approved, e.g. an emergency home visit.">
            <ActionForm action={issuePass} className="space-y-3" reset>
              <div><label className={labelCls} htmlFor="student">Student</label>
                <select id="student" name="student" className={inputCls} required>{residents.map((r) => <option key={r.student_id} value={r.student_id}>{r.student_name} · {r.room}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="kind">Kind</label><select id="kind" name="kind" className={inputCls}><option value="outing">Outing</option><option value="home">Home visit</option></select></div>
              <div><label className={labelCls} htmlFor="reason">Reason</label><input id="reason" name="reason" maxLength={300} required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="out">Leaves</label><input id="out" name="out" type="datetime-local" defaultValue={nowIst} required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="back">Back by</label><input id="back" name="back" type="datetime-local" defaultValue={backIst} required className={inputCls} /></div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Give the pass</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
      {typeof gate === "string" && (s.isHead || s.ctx.admin) && !s.ctx.readOnly && (
        <div className="mt-4 max-w-md">
          <Section title="Parent's OK for a home pass">
            <ActionForm action={setParentGate} className="flex items-end gap-2" key={gate}>
              <Hidden name="hostel" value={s.hostel.hostel_id} />
              <label className="sr-only" htmlFor="gate">Parent's OK</label>
              <select id="gate" name="mode" defaultValue={gate} className={inputCls}>
                <option value="none">Not needed</option><option value="told">Parent is told</option><option value="approve">Parent must approve</option>
              </select>
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </ActionForm>
          </Section>
        </div>
      )}
    </>
  );
}

// "Leaves" starts at now and "Back by" at 7 pm today (or 2 hours from now if later), as India-time datetime-local values
function passTimes() {
  const now = Date.now();
  return {
    nowIst: new Date(now + 330 * 60000).toISOString().slice(0, 16),
    backIst: new Date(Math.max(Date.parse(`${todayIST()}T19:00:00Z`), now + (330 + 120) * 60000)).toISOString().slice(0, 16),
  };
}

function PassButtons({ p, parent }: { p: Pass; parent: boolean }) {
  const one = (step: string, label: string, cls: string) => (
    <ActionForm action={passStep}><Hidden name="id" value={p.id} /><Hidden name="step" value={step} /><Submit className={cls} pending="Saving">{label}</Submit></ActionForm>
  );
  const withNote = (step: string, label: string) => (
    <details className="text-left"><summary className="cursor-pointer text-[13px] text-cx-muted">{label}</summary>
      <ActionForm action={passStep} className="mt-1.5 flex gap-1.5"><Hidden name="id" value={p.id} /><Hidden name="step" value={step} />
        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Why <input name="note" required maxLength={300} placeholder="Why" aria-label="Why" className={`${inputBase} w-36`} /></label><Submit className={btnGhost} pending="Saving">{label}</Submit></ActionForm></details>
  );
  return (
    <div className="flex flex-col items-end gap-1.5">
      {p.status === "pending" && <>{!parent && one("approve", "Approve", btnPrimary)}{withNote("decline", "Decline")}</>}
      {p.status === "approved" && <>{one("left", "Mark out", btnGhost)}{withNote("cancel", "Cancel")}</>}
      {p.status === "out" && one("back", "Mark back", btnGhost)}
    </div>
  );
}
