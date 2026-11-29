import { Suspense } from "react";
import type { Session } from "@/lib/session";
import { getManagementOverview, getOwnerSettings } from "@/lib/data/management";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { KVBarChart } from "@/components/charts";
import { DashHeader, StatCard, AnnouncementsPanel, EventsPanel } from "@/components/dashboards/parts";

// The head of the institution (Founder, Chairman, Director, Trustee): the whole institution at a glance,
// read-only. The overview reads the whole institution, so it streams in and is kept for a minute (0249).
const inr = (n: number | null | undefined) => (n == null ? "—" : `₹${Math.round(Number(n)).toLocaleString("en-IN")}`);
const ROLE: Record<string, string> = { principal: "Principal", office: "Office", subject_teacher: "Teachers", class_teacher: "Class teachers", transport: "Transport", management: "Management" };
const ENQ: [string, string][] = [["new", "New"], ["contacted", "Contacted"], ["visit_scheduled", "Visit booked"], ["applied", "Applied"], ["admitted", "Admitted"], ["not_interested", "Not interested"]];

export async function ManagementDashboard({ session }: { session: Session }) {
  const owner = await getOwnerSettings();
  return (
    <div>
      <DashHeader name={session.fullName} />
      <p className="-mt-3 mb-5 text-[13px] text-ink-500">{owner.title} · read-only view of {session.school.name}</p>
      <Suspense fallback={<div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-md border border-hair bg-surface" />)}</div>}>
        <Overview />
      </Suspense>
      <div className="grid gap-5 lg:grid-cols-2">
        <AnnouncementsPanel />
        <EventsPanel />
      </div>
    </div>
  );
}

async function Overview() {
  const ov = await getManagementOverview();
  if (!ov) return <p className="mb-6 text-[14px] text-ink-500">The overview could not be loaded. Try again in a minute.</p>;
  const staffTotal = Object.values(ov.staff ?? {}).reduce((a, b) => a + Number(b), 0);
  const ageing = ov.fees.ageing;
  const overdue = Number(ageing.d0_30) + Number(ageing.d31_60) + Number(ageing.d61_90) + Number(ageing.d90_plus);
  const collectedPct = ov.fees.billed_year > 0 ? Math.round((100 * ov.fees.collected_year) / ov.fees.billed_year) : null;
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Students" value={ov.students.toLocaleString("en-IN")} tone="gold" />
        <StatCard label="Staff" value={staffTotal} sub={Object.entries(ov.staff ?? {}).map(([r, n]) => `${n} ${ROLE[r] ?? r}`).join(" · ")} />
        <StatCard label="Attendance, last 30 days" value={ov.attendance_30d != null ? `${ov.attendance_30d}%` : "—"} tone={ov.attendance_30d != null && ov.attendance_30d < 75 ? "down" : "up"} />
        <StatCard label="Average result this year" value={ov.results?.average_pct != null ? `${ov.results.average_pct}%` : "—"}
          sub={ov.results?.below_35_pct != null ? `${ov.results.below_35_pct}% of marks below 35%` : undefined} />
      </div>

      <div className="mb-6 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader eyebrow="Fees this year" title={`${inr(ov.fees.collected_year)} collected${collectedPct != null ? ` (${collectedPct}% of ${inr(ov.fees.billed_year)})` : ""}`} />
          <CardBody className="pt-1">
            <p className="mb-3 text-[13px] text-ink-700">This month: <span className="font-semibold tabular">{inr(ov.fees.collected_month)}</span> · Overdue: <span className="font-semibold tabular">{inr(overdue)}</span></p>
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">Dues</th><th className="py-1 text-right font-medium">Amount</th></tr></thead>
              <tbody className="tabular">
                {([["Not yet due", ageing.not_due], ["Up to 30 days late", ageing.d0_30], ["31–60 days late", ageing.d31_60], ["61–90 days late", ageing.d61_90], ["Over 90 days late", ageing.d90_plus]] as [string, number][]).map(([l, v]) => (
                  <tr key={l} className="border-t border-hair"><td className="py-1.5">{l}</td><td className="py-1.5 text-right">{inr(v)}</td></tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
        <Card>
          <CardHeader eyebrow="Admissions this year" title={`${Object.values(ov.admissions).reduce((a, b) => a + Number(b), 0)} enquiries`} />
          <CardBody className="pt-1">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ENQ.map(([k, l]) => (
                <div key={k} className="rounded-md border border-hair bg-surface px-3 py-2">
                  <div className="text-[12px] text-ink-500">{l}</div>
                  <div className="text-[20px] font-semibold tabular text-ink-900">{Number(ov.admissions[k] ?? 0)}</div>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>

      {ov.enrolment.length > 1 && (
        <Card className="mb-6">
          <CardHeader eyebrow="Enrolment" title="Students by year" />
          <CardBody className="pt-2"><KVBarChart data={ov.enrolment.map((e) => ({ name: e.year, students: Number(e.students) }))} xKey="name" valueKey="students" height={220} /></CardBody>
        </Card>
      )}

      {ov.campuses && ov.campuses.length > 1 && (
        <Card className="mb-6">
          <CardHeader eyebrow="Campuses" title="Campuses compared" />
          <CardBody className="overflow-x-auto pt-1">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead><tr className="text-left text-ink-500"><th className="py-1 font-medium">Campus</th><th className="py-1 text-right font-medium">Students</th><th className="py-1 text-right font-medium">Staff</th><th className="py-1 text-right font-medium">Attendance (30 days)</th><th className="py-1 text-right font-medium">Fees this month</th></tr></thead>
              <tbody className="tabular">
                {ov.campuses.map((c) => (
                  <tr key={c.name} className="border-t border-hair"><td className="py-1.5">{c.name}</td><td className="py-1.5 text-right">{c.students}</td><td className="py-1.5 text-right">{c.staff}</td>
                    <td className="py-1.5 text-right">{c.attendance_30d != null ? `${c.attendance_30d}%` : "—"}</td><td className="py-1.5 text-right">{inr(c.collected_month)}</td></tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
      )}

      <Card className="mb-6">
        <CardHeader eyebrow="Recent activity" title="What changed lately" />
        <CardBody className="pt-1">
          {ov.activity.length === 0 ? <p className="text-[13px] text-ink-500">Nothing yet.</p> : (
            <ul className="divide-y divide-hair text-[13px]">
              {ov.activity.map((a, i) => (
                <li key={i} className="flex flex-wrap gap-x-2 py-1.5">
                  <span className="font-medium text-ink-900">{a.who ?? "Someone"}</span>
                  <span className="text-ink-700">{a.action} {a.what.replace(/_/g, " ")}{a.label ? `: ${a.label}` : ""}</span>
                  <span className="ml-auto text-ink-500">{new Date(new Date(a.at).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16).replace("T", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}
