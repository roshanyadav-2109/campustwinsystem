/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { gateScope, DESK_TABS, PASS_STATUS } from "@/lib/frontdesk/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { ActBtn } from "@/lib/library/buttons";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtTime } from "@/lib/format";
import { passRaise, passDecide } from "../actions";
import { StudentPick } from "./student-pick";

export const metadata = { title: "Early pick-up passes" };

const VIEWS = [["waiting", "Waiting"], ["today", "Today"], ["recent", "Last 7 days"]] as const;
const tone = (st: string) => (st === "approved" ? "ok" : st === "requested" ? "warn" : st === "rejected" ? "bad" : "off") as "ok" | "warn" | "bad" | "off";

// Early pick-up (schools): parents ask in CampusTwin, or the desk raises one when a parent phones; the desk approves,
// and the gate records the child leaving (scan or button). Parents are told at every step by CampusTwin.
export default async function Passes({ searchParams }: { searchParams: Promise<{ u?: string; v?: string }> }) {
  const sp = await searchParams;
  const s = await gateScope(sp, "desk");
  if (s.ctx.school.higherEd) redirect("/front-desk");
  const view = VIEWS.find(([k]) => k === sp.v)?.[0] ?? "today";
  const [{ data }, { data: waiting }] = await Promise.all([
    s.ldb.rpc("ops_fd_passes", { p_unit: s.unit?.id ?? null, p_view: view }),
    s.ldb.rpc("ops_fd_passes", { p_unit: s.unit?.id ?? null, p_view: "waiting" }),
  ]);
  const rows = (data ?? []) as any[];
  const nWaiting = (waiting ?? []).length;
  return (
    <>
      <PageHeader title="Early pick-up passes" sub="Approve or decline parents' requests, raise one when a parent phones, and record when the child leaves." />
      <UnitSwitch units={s.units} current={s.unit?.id ?? null} base="/front-desk/passes" label="Desk" />
      <SectionTabs items={DESK_TABS(false)} at="/front-desk/passes" qs={s.qs} />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {VIEWS.map(([k, l]) => (
          <Link key={k} href={`/front-desk/passes${s.qs}${s.qs ? "&" : "?"}v=${k}`} aria-current={view === k ? "page" : undefined}
            className={`rounded-md border px-2.5 py-1 text-[13px] ${view === k ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2"}`}>{l}{k === "waiting" && nWaiting ? ` (${nWaiting})` : ""}</Link>
        ))}
      </div>
      <Section flush>
        {!rows.length ? <Empty>No passes here.</Empty> : (
          <Table head={[{ label: "Student" }, { label: "Leaves" }, { label: "With" }, { label: "Reason" }, { label: "Status" }, { label: "" }]}>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className={td}><span className="font-medium text-cx-text">{p.student_name}</span> <span className="text-[12.5px] text-cx-muted">{[p.class_label, p.admission_no].filter(Boolean).join(" · ")}</span></td>
                <td className={td}>{new Date(p.leave_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })} {fmtTime(p.leave_at)}</td>
                <td className={td}>{p.pickup_name}{p.pickup_relation ? ` (${p.pickup_relation})` : ""}{p.pickup_phone ? <span className="block text-[12.5px] text-cx-muted">{p.pickup_phone}</span> : null}</td>
                <td className={td}>{p.reason}</td>
                <td className={td}><Status tone={tone(p.status)}>{PASS_STATUS[p.status] ?? p.status}{p.status === "left" && p.left_at ? ` ${fmtTime(p.left_at)}` : ""}</Status>
                  {p.decision_note ? <span className="block text-[12px] text-cx-muted">{p.decision_note}</span> : null}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  {s.canAct && p.status === "requested" && (
                    <span className="inline-flex flex-wrap justify-end gap-1.5">
                      <ActBtn action={passDecide} fields={{ id: p.id, status: "approved" }} label="Approve" />
                      <ActionForm action={passDecide} className="inline-flex gap-1">
                        <input type="hidden" name="id" value={p.id} /><input type="hidden" name="status" value="rejected" />
                        <input name="note" maxLength={200} placeholder="Why not" aria-label="Why not approved" className={`${inputCls} !w-32`} />
                        <Submit className={btnGhost}>Decline</Submit>
                      </ActionForm>
                    </span>
                  )}
                  {s.canAct && p.status === "approved" && (
                    <span className="inline-flex gap-1.5">
                      <ActBtn action={passDecide} fields={{ id: p.id, status: "left" }} label="Has left" />
                      <ActBtn action={passDecide} fields={{ id: p.id, status: "cancelled" }} label="Cancel" quiet confirm="Cancel this pass? The parents are told." />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {s.canAct && s.unit && (
        <div className="mt-4">
          <Section title="Raise a pass" desc="When a parent phones or comes to the desk. The pass then needs approval like any other.">
            <ActionForm action={passRaise} reset className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
              <input type="hidden" name="unit" value={s.unit.id} />
              <div className="sm:col-span-2"><StudentPick /></div>
              <div><label className={labelCls} htmlFor="p-leave">Leaves at</label><input id="p-leave" name="leave_at" type="datetime-local" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-pick">Picked up by</label><input id="p-pick" name="pickup" maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-rel">Relation</label><input id="p-rel" name="relation" maxLength={40} placeholder="Mother" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="p-ph">Phone</label><input id="p-ph" name="phone" maxLength={16} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls} htmlFor="p-why">Reason</label><input id="p-why" name="reason" maxLength={200} className={inputCls} /></div>
              <div className="flex items-end"><Submit className={btnPrimary}>Raise</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </>
  );
}
