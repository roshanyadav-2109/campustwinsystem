import Link from "@/components/ui/hover-link";
import { getSession, getCurrentYear } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { cn, strParam } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusPill, type Status } from "@/components/ui/status";
import {
  getApprovedDays, getLeaveRequests, getLeaveTypes, getOnLeave, getStaffLeave, getStaffList, schoolDate,
  type LeaveStatus, type LeaveType, type StaffRef,
} from "@/lib/data/hr";
import { ApplyLeaveForm, CancelLeaveButton, LeaveDecision } from "@/components/hr/leave-ui";
import { LeaveTypesEditor } from "@/components/hr/leave-types";
import { BulkProvider, BulkTick } from "@/components/ui/bulk";
import { approveStaffLeaves } from "./actions";
import { fmtDate, fmtDays, fmtRange, LEAVE_STATUS_LABEL, roleLabel } from "@/components/hr/format";
import { higherWords } from "@/i18n/translate";

type SP = Promise<Record<string, string | string[] | undefined>>;
type View = "my" | "requests" | "types";

const TITLE = "Staff leave";
const BASE = "/dashboard/hr";

const tabCls = (on: boolean) =>
  cn("rounded-sm border px-3.5 py-2 text-[14px] font-medium transition-colors",
    on ? "border-[#0F6CBD] bg-[#EBF3FC] font-semibold text-[#0F6CBD]" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]");
const chipCls = (on: boolean) =>
  cn("inline-flex h-8 items-center rounded-sm border px-3 text-[13px] font-medium transition-colors",
    on ? "border-[#0F6CBD] bg-[#EBF3FC] font-semibold text-[#0F6CBD]" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]");

const STATUS_TONE: Record<LeaveStatus, Status> = { pending: "watch", approved: "up", rejected: "down", cancelled: "flat" };
const round1 = (x: number) => Math.round(x * 10) / 10;
const th = "py-2 pr-3 font-semibold";
const td = "py-2 pr-3 text-ink-900";

export default async function HrPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const session = (await getSession())!;
  const sp = await searchParams;

  if (!session.staffId) {
    return (<div><PageHeader title={TITLE} /><EmptyState art="no-access" title="This page is for staff" /></div>);
  }
  const staffId = session.staffId;

  const [year, typeRes] = await Promise.all([getCurrentYear(), getLeaveTypes()]);
  if (typeRes.missing) {
    return (<div><PageHeader title={TITLE} /><EmptyState art="coming-soon" title="Staff leave isn't set up yet" hint={higherWords("It will appear here once the school office has switched it on.", session.school.edition)} /></div>);
  }
  if (!year) return (<div><PageHeader title={TITLE} /><EmptyState title={higherWords("No school year is open yet", session.school.edition)} hint="The office creates each new year and starts it on the Promotion page; a brand-new institution's first year is opened by CampusTwin support. See Who to contact." /></div>);
  const types = typeRes.types;

  const isAdmin = session.isAdminScope;
  const isOffice = session.staffRole === "office";
  const wanted = strParam(sp.view);
  const allowed: View[] = isAdmin ? ["my", "requests", "types"] : ["my"];
  const view: View = allowed.includes(wanted as View) ? (wanted as View) : "my";

  const tabs: { view: View; label: string }[] = [
    { view: "my", label: "My leave" },
    ...(isAdmin ? ([
      { view: "requests", label: "Leave requests" },
      { view: "types", label: "Leave types" },
    ] as { view: View; label: string }[]) : []),
  ];

  const description: Record<View, string> = {
    my: `Your leave for ${year.name}.`,
    requests: "Leave asked for by staff, and who is away today.",
    types: "The kinds of leave staff can take, and how many days a year each allows.",
  };

  return (
    <div>
      <PageHeader title={TITLE} description={description[view]} />
      <nav className="mb-5 flex flex-wrap gap-1.5 border-b border-hair pb-3" aria-label={TITLE}>
        {tabs.map((t) => (
          <Link prefetch={false} key={t.view} href={t.view === "my" ? BASE : `${BASE}?view=${t.view}`}
            aria-current={t.view === view ? "page" : undefined} className={tabCls(t.view === view)}>
            {t.label}
          </Link>
        ))}
      </nav>
      {view === "my" && <MyLeave staffId={staffId} yearId={year.id} types={types} />}
      {view === "requests" && <Requests staffId={staffId} yearId={year.id} types={types} status={strParam(sp.status)} />}
      {view === "types" && <LeaveTypesEditor canEdit={isOffice} types={types.map((t) => ({ id: t.id, code: t.code, name: t.name, daysPerYear: t.days_per_year, isPaid: t.is_paid, active: t.active, chain: (t as unknown as { chain?: string }).chain }))} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// My leave: balances, apply, history
// ---------------------------------------------------------------------------
async function MyLeave({ staffId, yearId, types }: { staffId: number; yearId: number; types: LeaveType[] }) {
  const [leaves, me] = await Promise.all([getStaffLeave(staffId, yearId), (await createClient()).rpc("link_staff_me" as never)]);
  // linked to Eternity HR (0572): leave is applied for and approved in HR
  const inHr = !!(me.data as unknown as { linked?: boolean } | null)?.linked;
  const typeById = new Map(types.map((t) => [t.id, t]));
  const taken = new Map<number, number>();
  for (const l of leaves) if (l.status === "approved") taken.set(l.leave_type_id, (taken.get(l.leave_type_id) ?? 0) + l.days);
  const remaining = (t: LeaveType) => round1(Math.max(0, t.days_per_year - (taken.get(t.id) ?? 0)));

  return (
    <div>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {types.filter((t) => t.active || taken.has(t.id)).map((t) => {
          const used = round1(taken.get(t.id) ?? 0);
          return (
            <Card key={t.id}>
              <CardBody>
                <div className="text-[13px] font-semibold text-ink-900">{t.name}</div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="tabular text-[26px] font-semibold leading-none text-ink-900">{t.is_paid ? remaining(t) : used}</span>
                  <span className="text-[13px] text-ink-500">{t.is_paid ? "left" : "taken"}</span>
                </div>
                <div className="mt-2 text-[13px] text-ink-700">
                  {t.is_paid
                    ? <>Allowed <span className="tabular">{t.days_per_year}</span>, taken <span className="tabular">{used}</span></>
                    : "Unpaid, no limit"}
                </div>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader title="My leave history" />
          <CardBody>
            {leaves.length === 0 ? (
              <EmptyState title="No leave yet this year" hint="Requests you send appear here with their status." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-[14px]">
                  <thead>
                    <tr className="border-b border-hair text-left text-[12px] text-ink-700">
                      <th className={th}>Dates</th>
                      <th className={th}>Type</th>
                      <th className={th}>Days</th>
                      <th className={th}>Status</th>
                      <th className="py-2"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaves.map((l) => (
                      <tr key={l.id} className="border-b border-hair align-top last:border-0">
                        <td className={td}>
                          <div className="font-medium">{fmtRange(l.from_date, l.to_date)}</div>
                          <div className="text-[13px] text-ink-500">{l.reason}</div>
                          {l.decision_note && <div className="mt-0.5 text-[13px] text-ink-700">Note: {l.decision_note}</div>}
                          {(l.step_log ?? []).map((g, i) => <div key={i} className="mt-0.5 text-[12px] text-ink-700">{g.step === "hod" ? "Head of Department" : "Dean"}{g.name ? ` (${g.name})` : ""}: {g.ok ? "recommended" : "refused"}{g.note ? `, ${g.note}` : ""}{g.override ? " (moved on by the office)" : ""}</div>)}
                          {l.status === "pending" && l.step && l.step !== "final" && <div className="mt-0.5 text-[12px] font-medium text-ink-900">Waiting for the {l.step === "hod" ? "Head of Department" : "Dean"}</div>}
                        </td>
                        <td className={td}>{typeById.get(l.leave_type_id)?.name ?? "-"}</td>
                        <td className={cn(td, "tabular whitespace-nowrap")}>{fmtDays(l.days)}</td>
                        <td className={td}><StatusPill status={STATUS_TONE[l.status]}>{LEAVE_STATUS_LABEL[l.status]}</StatusPill></td>
                        <td className="py-2 text-right">{l.status === "pending" && <CancelLeaveButton id={l.id} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>
        <div>
          {inHr ? (
            <Card><CardHeader title="Apply for leave" /><CardBody><p className="text-[13.5px] text-ink-700">Your leave is managed in Eternity HR. Apply there. Approved leave marks you away for substitutions automatically.</p></CardBody></Card>
          ) : (
            <ApplyLeaveForm types={types.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, code: t.code, isPaid: t.is_paid, remaining: remaining(t) }))} />
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Leave requests (principal and office)
// ---------------------------------------------------------------------------
const FILTERS: { key: LeaveStatus | "all"; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];

async function Requests({ staffId, yearId, types, status }: { staffId: number; yearId: number; types: LeaveType[]; status: string | null }) {
  const filter = FILTERS.find((f) => f.key === status)?.key ?? "pending";
  const today = schoolDate();
  const [requests, approved, staff, away] = await Promise.all([
    getLeaveRequests(yearId, filter), getApprovedDays(yearId), getStaffList(), getOnLeave(today),
  ]);
  const staffById = new Map<number, StaffRef>(staff.map((s) => [s.id, s]));
  const typeById = new Map(types.map((t) => [t.id, t]));
  // requests this person can approve now: waiting, not their own, not still with the Head of Department or Dean
  const decidable = (l: (typeof requests)[number]) => l.status === "pending" && l.staff_id !== staffId && (!l.step || l.step === "final");
  const bulkIds = requests.filter(decidable).map((l) => l.id);
  const balanceLeft = (sid: number, t: LeaveType | undefined) =>
    !t ? "-" : !t.is_paid ? "No limit" : `${round1(Math.max(0, t.days_per_year - (approved.get(`${sid}:${t.id}`) ?? 0)))} of ${t.days_per_year}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div>
        <div className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link prefetch={false} key={f.key} href={`${BASE}?view=requests&status=${f.key}`} className={chipCls(f.key === filter)}>{f.label}</Link>
          ))}
        </div>
        {requests.length === 0 ? (
          <Card><EmptyState art={filter === "pending" ? "all-done" : "nothing-yet"}
            title={filter === "pending" ? "No requests are waiting" : "No requests to show"} /></Card>
        ) : (
          <BulkProvider ids={bulkIds} verb="Approve" action={approveStaffLeaves}>
          <div className="space-y-3">
            {requests.map((l) => {
              const person = staffById.get(l.staff_id);
              const type = typeById.get(l.leave_type_id);
              const decider = l.decided_by ? staffById.get(l.decided_by) : null;
              return (
                <Card key={l.id}>
                  <CardBody>
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        {decidable(l) && <BulkTick id={l.id} label={person?.full_name ?? "Staff member"} />}
                        <div className="text-[15px] font-semibold text-ink-900">{person?.full_name ?? "Staff member"}</div>
                        <div className="text-[13px] text-ink-500">{roleLabel(person?.role)}{person?.employee_code ? `, ${person.employee_code}` : ""}</div>
                      </div>
                      <StatusPill status={STATUS_TONE[l.status]}>{LEAVE_STATUS_LABEL[l.status]}</StatusPill>
                    </div>
                    <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-4">
                      <div><dt className="text-[12px] text-ink-500">Type</dt><dd className="text-ink-900">{type?.name ?? "-"}</dd></div>
                      <div><dt className="text-[12px] text-ink-500">Dates</dt><dd className="text-ink-900">{fmtRange(l.from_date, l.to_date)}</dd></div>
                      <div><dt className="text-[12px] text-ink-500">Days</dt><dd className="tabular text-ink-900">{fmtDays(l.days)}</dd></div>
                      <div><dt className="text-[12px] text-ink-500">Balance left</dt><dd className="tabular text-ink-900">{balanceLeft(l.staff_id, type)}</dd></div>
                    </dl>
                    <p className="mt-3 text-[14px] text-ink-900"><span className="text-ink-500">Reason: </span>{l.reason}</p>
                    {(l.step_log ?? []).map((g, i) => <div key={i} className="mt-1 text-[12px] text-ink-700">{g.step === "hod" ? "Head of Department" : "Dean"}{g.name ? ` (${g.name})` : ""}: {g.ok ? "recommended" : "refused"}{g.note ? `, ${g.note}` : ""}{g.override ? " (moved on by the office)" : ""}</div>)}
                          {l.status === "pending" && l.step && l.step !== "final" && <div className="mt-1 text-[12px] font-medium text-ink-900">Waiting for the {l.step === "hod" ? "Head of Department" : "Dean"}</div>}
                    {l.status === "pending" ? (
                      <div className="mt-3 border-t border-hair pt-3">
                        {l.staff_id === staffId
                          ? <p className="text-[13px] text-ink-500">This is your own request. Someone else must decide it.</p>
                          : <LeaveDecision id={l.id} />}
                      </div>
                    ) : (l.status === "approved" || l.status === "rejected") && (
                      <p className="mt-3 border-t border-hair pt-3 text-[13px] text-ink-700">
                        {LEAVE_STATUS_LABEL[l.status]}{decider ? ` by ${decider.full_name}` : ""}{l.decided_at ? ` on ${fmtDate(l.decided_at)}` : ""}
                        {l.decision_note ? `. Note: ${l.decision_note}` : ""}
                      </p>
                    )}
                  </CardBody>
                </Card>
              );
            })}
          </div>
          </BulkProvider>
        )}
      </div>
      <div>
        <Card>
          <CardHeader title="On leave today" action={<span className="text-[13px] text-ink-500">{fmtDate(today)}</span>} />
          <CardBody>
            {away.length === 0 ? (
              <p className="text-[14px] text-ink-500">Nobody is on approved leave today.</p>
            ) : (
              <ul className="space-y-3">
                {away.map((l) => {
                  const person = staffById.get(l.staff_id);
                  return (
                    <li key={l.id}>
                      <div className="text-[14px] font-medium text-ink-900">{person?.full_name ?? "Staff member"}</div>
                      <div className="text-[13px] text-ink-500">
                        {roleLabel(person?.role)}, {typeById.get(l.leave_type_id)?.name ?? "Leave"}, {l.days === 0.5 ? "half day" : fmtRange(l.from_date, l.to_date)}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
