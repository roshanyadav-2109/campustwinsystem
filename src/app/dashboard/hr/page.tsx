// Staff leave: my own (what is left, every request, applying), and for the principal and the office everyone's requests and the kinds.
import { getSession, getCurrentYear } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { strParam } from "@/lib/utils";
import {
  getApprovedDays, getLeaveRequests, getLeaveTypes, getOnLeave, getStaffLeave, getStaffList, schoolDate,
  type LeaveStatus, type LeaveType, type StaffLeave, type StaffRef,
} from "@/lib/data/hr";
import { ApplyLeaveForm, CancelLeaveButton, LeaveDecision } from "@/components/hr/leave-ui";
import { LeaveTypesEditor } from "@/components/hr/leave-types";
import { BulkProvider, BulkTick } from "@/components/ui/bulk";
import { approveStaffLeaves } from "./actions";
import { fmtDate, fmtDays, fmtRange, LEAVE_STATUS_LABEL, roleLabel } from "@/components/hr/format";
import { higherWords } from "@/i18n/translate";
import { Empty, Filter, FilterBar, PageHead, Tabs } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { StaffName } from "@/ui/student-name";

type SP = Promise<Record<string, string | string[] | undefined>>;
type View = "my" | "requests" | "types";

const TITLE = "Staff leave";
const BASE = "/dashboard/hr";
const round1 = (x: number) => Math.round(x * 10) / 10;

const state = (s: LeaveStatus) => (s === "approved" ? <span className="kc-word"><Sign kind="ok" size={18} />Approved</span> : s === "rejected" ? <span className="kc-word"><Sign kind="no" size={18} />Rejected</span> : LEAVE_STATUS_LABEL[s]);
const deanOrHod = (step: string) => (step === "hod" ? "Head of Department" : "Dean");
/** What was recommended on the way, and who it waits for now. */
const trail = (l: StaffLeave): [string, React.ReactNode][] => [
  ...(l.step_log ?? []).map((g): [string, React.ReactNode] => [deanOrHod(g.step), `${g.ok ? "Recommended" : "Refused"}${g.name ? ` by ${g.name}` : ""}${g.note ? `. ${g.note}` : ""}${g.override ? " (moved on by the office)" : ""}`]),
  ["Waiting for", l.status === "pending" && l.step && l.step !== "final" && deanOrHod(l.step)],
];

export default async function HrPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const session = (await getSession())!;
  const sp = await searchParams;
  const only = (title: string, line?: string) => <div><PageHead title={TITLE} /><Empty icon="calendar" title={title} line={line} /></div>;

  if (!session.staffId) return only("This page is for staff");
  const staffId = session.staffId;
  const [year, typeRes] = await Promise.all([getCurrentYear(), getLeaveTypes()]);
  if (typeRes.missing) return only("Staff leave isn't ready yet", higherWords("It will appear here once the school office has switched it on.", session.school.edition));
  if (!year) return only(higherWords("No school year is open yet", session.school.edition), "The office creates each new year on the Promotion page.");
  const types = typeRes.types;

  const isAdmin = session.isAdminScope;
  const wanted = strParam(sp.view) as View;
  const view: View = isAdmin && (wanted === "requests" || wanted === "types") ? wanted : "my";
  const tabs = isAdmin && (
    <Tabs label={TITLE} items={([["my", "My leave"], ["requests", "Leave requests"], ["types", "Kinds of leave"]] as const).map(([v, label]) => ({ href: v === "my" ? BASE : `${BASE}?view=${v}`, label, active: v === view }))} />
  );
  if (view === "requests") return <div><PageHead title={TITLE} />{tabs}<Requests staffId={staffId} yearId={year.id} types={types} status={strParam(sp.status)} /></div>;
  if (view === "types") {
    return (
      <div>
        <PageHead title={TITLE} />{tabs}
        <LeaveTypesEditor canEdit={session.staffRole === "office"} higherEd={!!session.school.higherEd} types={types.map((t) => ({ id: t.id, code: t.code, name: t.name, daysPerYear: t.days_per_year, isPaid: t.is_paid, active: t.active, chain: (t as unknown as { chain?: string }).chain }))} />
      </div>
    );
  }
  return <MyLeave staffId={staffId} yearId={year.id} types={types} tabs={tabs} />;
}

// ---- my leave: what is left, every request of the year, and applying at the side
async function MyLeave({ staffId, yearId, types, tabs }: { staffId: number; yearId: number; types: LeaveType[]; tabs: React.ReactNode }) {
  const [leaves, me] = await Promise.all([getStaffLeave(staffId, yearId), (await createClient()).rpc("link_staff_me" as never)]);
  // linked to Eternity HR (0572): leave is applied for and approved in HR
  const inHr = !!(me.data as unknown as { linked?: boolean } | null)?.linked;
  const typeById = new Map(types.map((t) => [t.id, t]));
  const taken = new Map<number, number>();
  for (const l of leaves) if (l.status === "approved") taken.set(l.leave_type_id, (taken.get(l.leave_type_id) ?? 0) + l.days);
  const remaining = (t: LeaveType) => round1(Math.max(0, t.days_per_year - (taken.get(t.id) ?? 0)));
  const shown = types.filter((t) => t.active || taken.has(t.id));
  return (
    <div>
      <PageHead title={TITLE}>
        {!inHr && <PanelButton label="Apply for leave" icon="new"><ApplyLeaveForm types={types.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, code: t.code, isPaid: t.is_paid, remaining: remaining(t) }))} /></PanelButton>}
      </PageHead>
      {tabs}
      {inHr && <div className="mb-6"><None>Your leave is managed in Eternity HR. Apply there.</None></div>}
      <FactBlocks facts={shown.map((t) => [t.name, t.is_paid ? `${remaining(t)}/${t.days_per_year} left` : `${round1(taken.get(t.id) ?? 0)} taken, unpaid`])} />
      <Records label="My leave" none="No leave taken this year"
        columns={[{ label: "Dates", width: "26%" }, { label: "Kind", width: "20%" }, { label: "Days", width: "12%" }, { label: "Reason", wide: true }, { label: "Status", width: "16%" }]}
        rows={leaves.map((l) => {
          const kind = typeById.get(l.leave_type_id)?.name ?? "";
          return {
            id: l.id, name: kind || "Leave", cells: [fmtRange(l.from_date, l.to_date), kind, fmtDays(l.days), l.reason, <span key="s">{state(l.status)}</span>],
            body: <Facts facts={[["Status", state(l.status)], ["Dates", fmtRange(l.from_date, l.to_date)], ["Days", fmtDays(l.days)], ["Reason", l.reason], ...trail(l), ["Note", l.decision_note]]} />,
            foot: l.status === "pending" ? <CancelLeaveButton id={l.id} /> : undefined,
          };
        })} />
    </div>
  );
}

// ---- everyone's requests (principal and office)
const FILTERS: { key: LeaveStatus | "all"; label: string }[] = [
  { key: "pending", label: "Waiting" }, { key: "approved", label: "Approved" }, { key: "rejected", label: "Rejected" }, { key: "cancelled", label: "Cancelled" }, { key: "all", label: "All" },
];

async function Requests({ staffId, yearId, types, status }: { staffId: number; yearId: number; types: LeaveType[]; status: string | null }) {
  const filter = FILTERS.find((f) => f.key === status)?.key ?? "pending";
  const [requests, approved, staff, away] = await Promise.all([getLeaveRequests(yearId, filter), getApprovedDays(yearId), getStaffList(), getOnLeave(schoolDate())]);
  const staffById = new Map<number, StaffRef>(staff.map((s) => [s.id, s]));
  const typeById = new Map(types.map((t) => [t.id, t]));
  const nameOf = (id: number) => staffById.get(id)?.full_name ?? "Staff member";
  // requests this person can approve now: waiting, not their own, not still with the Head of Department or Dean
  const decidable = (l: StaffLeave) => l.status === "pending" && l.staff_id !== staffId && (!l.step || l.step === "final");
  const bulkIds = requests.filter(decidable).map((l) => l.id), ticks = bulkIds.length > 1;
  const balanceLeft = (sid: number, t: LeaveType | undefined) => (!t ? null : !t.is_paid ? "No limit" : `${round1(Math.max(0, t.days_per_year - (approved.get(`${sid}:${t.id}`) ?? 0)))}/${t.days_per_year}`);
  return (
    <BulkProvider ids={bulkIds} verb="Approve" action={approveStaffLeaves}>
      <FilterBar right={(
        <PanelButton kind="secondary" size={28} label={away.length ? `${away.length} away today` : "Nobody away today"} title="Away today">
          {away.length === 0 ? <None>Nobody is on approved leave today.</None> : (
            <ul className="space-y-2">{away.map((l) => <li key={l.id} className="rounded-[8px] bg-panel px-4 py-3"><b className="block font-semibold"><StaffName id={l.staff_id} name={nameOf(l.staff_id)} /></b>{[roleLabel(staffById.get(l.staff_id)?.role), typeById.get(l.leave_type_id)?.name ?? "Leave", l.days === 0.5 ? "half day" : fmtRange(l.from_date, l.to_date)].join(", ")}</li>)}</ul>
          )}
        </PanelButton>
      )}>
        <Filter label="Status" changed={filter !== "pending"} items={FILTERS.map((f) => ({ href: `${BASE}?view=requests&status=${f.key}`, label: f.label, active: f.key === filter }))} />
      </FilterBar>
      <Records art="no-requests" key={filter} label="Leave requests" size={100} none={filter === "pending" ? "No requests are waiting." : "No requests to show."}
        columns={[{ label: "Name", width: "20%" }, { label: "Kind", width: "14%" }, { label: "Dates", width: "22%" }, { label: "Days", width: "9%" }, { label: "Left this year", width: "11%", wide: true }, { label: "Status" }, ...(ticks ? [{ label: "Several at once", width: "128px" }] : [])]}
        rows={requests.map((l) => {
          const person = staffById.get(l.staff_id), type = typeById.get(l.leave_type_id), waits = l.status === "pending" && l.step && l.step !== "final";
          return {
            id: l.id, name: nameOf(l.staff_id),
            cells: [<StaffName key="n" id={l.staff_id} name={nameOf(l.staff_id)} />, type?.name ?? "", fmtRange(l.from_date, l.to_date), fmtDays(l.days), balanceLeft(l.staff_id, type), <span key="s">{waits ? `With the ${deanOrHod(l.step!)}` : state(l.status)}</span>, ...(ticks ? [decidable(l) && <span key="t" className="relative z-10"><BulkTick id={l.id} label={nameOf(l.staff_id)} /></span>] : [])],
            body: (
              <>
                <Facts facts={[["Status", state(l.status)], ["Work", roleLabel(person?.role)], ["Employee number", person?.employee_code], ["Kind", type?.name], ["Dates", fmtRange(l.from_date, l.to_date)], ["Days", fmtDays(l.days)], ["Left this year", balanceLeft(l.staff_id, type)], ["Reason", l.reason], ...trail(l),
                  ["Decided by", l.status !== "pending" && l.decided_by && <StaffName key="by" id={l.decided_by} name={nameOf(l.decided_by)} />], ["Decided on", l.status !== "pending" && l.decided_at && fmtDate(l.decided_at)], ["Note", l.status !== "pending" && l.decision_note]]} />
                {l.status === "pending" && l.staff_id === staffId && <p>This is your own request. Someone else must decide it.</p>}
              </>
            ),
            foot: l.status === "pending" && l.staff_id !== staffId ? <LeaveDecision key={l.id} id={l.id} /> : undefined,
          };
        })} />
    </BulkProvider>
  );
}
