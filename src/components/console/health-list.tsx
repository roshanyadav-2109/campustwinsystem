import Link from "@/components/ui/hover-link";
import * as H from "@/lib/customer-health";
import { inr } from "@/lib/sales-shared";
import { ZoneHeader, ConsoleTable, Kpi, kpiStrip } from "@/components/console/table";

// Customer health list (1022): the at-risk list with reasons, or every institution with its score and signals.
export function Score({ v }: { v: number }) {
  return (
    <span className="flex min-w-[110px] items-center gap-2">
      <span className="w-7 text-right font-semibold tabular-nums text-cx-text">{v}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-cx-raised" aria-hidden><span className="block h-full rounded-full bg-cx-text" style={{ width: `${v}%` }} /></span>
    </span>
  );
}
const trend = (x: H.HealthRow) => (x.was == null ? <span className="text-cx-muted">-</span> : x.score - x.was === 0 ? "0" : <span className={x.score < x.was ? "font-medium text-cx-bad" : "text-cx-text"}>{x.score > x.was ? "+" : ""}{x.score - x.was}</span>);
const name = (x: H.HealthRow) => (
  <span><Link href={`/console/customer-health/${x.kind}/${x.id}`} className="font-medium text-cx-link hover:underline">{x.name}</Link>
    <span className="block text-[12px] text-cx-muted">{x.kind === "university" ? `University, ${x.signals.campuses} campuses` : "School or college"}{x.signals.onboarding === "active" ? " · in onboarding" : ""}</span></span>
);

export async function HealthList({ email, risk }: { email: string; risk: boolean }) {
  const r = await H.list(email);
  const all = r.rows ?? [];
  const rows = risk ? all.filter((x) => x.at_risk) : all;
  const avg = all.length ? Math.round(all.reduce((n, x) => n + x.score, 0) / all.length) : 0;
  const falling = all.filter((x) => x.was != null && x.score <= x.was - 10).length;
  const when = r.computed_at ? new Date(r.computed_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : null;
  return (
    <div className="space-y-4">
      <ZoneHeader title={risk ? "Customers at risk" : "All institutions"} sub={when ? `Worked out ${when} from the last 30 days` : undefined} />
      <div className={kpiStrip}>
        <Kpi label="Institutions" value={all.length} href={risk ? "/console/customer-health/all" : undefined} />
        <Kpi label="At risk" value={all.filter((x) => x.at_risk).length} href={risk ? undefined : "/console/customer-health"} />
        <Kpi label="Average score" value={avg} />
        <Kpi label="Down 10 or more in a week" value={falling} />
      </div>
      {risk ? (
        <ConsoleTable rows={rows} rowKey={(x) => `${x.kind}-${x.id}`} empty="No institution is at risk."
          columns={[
            { key: "n", label: "Institution", render: name },
            { key: "s", label: "Score", width: "150px", render: (x) => <Score v={x.score} /> },
            { key: "w", label: "Week", align: "right", render: trend },
            { key: "r", label: "Why", render: (x) => <ul className="space-y-0.5 py-1.5 text-[13px] text-cx-text">{x.reasons.map((t) => <li key={t}>{t}</li>)}</ul> },
          ]} />
      ) : (
        <ConsoleTable rows={rows} rowKey={(x) => `${x.kind}-${x.id}`} empty="No institution yet."
          columns={[
            { key: "n", label: "Institution", render: name },
            { key: "s", label: "Score", width: "150px", render: (x) => <Score v={x.score} /> },
            { key: "w", label: "Week", align: "right", render: trend },
            { key: "st", label: "Staff active", align: "right", render: (x) => `${x.signals.staff_rate}%` },
            { key: "a", label: "Attendance", align: "right", render: (x) => (x.signals.section_days ? `${x.signals.attendance_rate}%` : "None") },
            { key: "f", label: "Families", align: "right", render: (x) => (x.signals.families ? `${x.signals.family_rate}%` : "None") },
            { key: "m", label: "Marks", align: "right", render: (x) => x.signals.marks.toLocaleString("en-IN") },
            { key: "o", label: "Overdue", align: "right", render: (x) => (x.signals.restricted ? "Restricted" : x.signals.overdue > 0 ? inr(x.signals.overdue) : "-") },
            { key: "t", label: "Tickets", align: "right", render: (x) => (x.signals.tickets_urgent ? <strong className="text-cx-bad">{x.signals.tickets_open}</strong> : x.signals.tickets_open) },
            { key: "k", label: "Risk", render: (x) => (x.at_risk ? <strong className="text-cx-bad">At risk</strong> : <span className="text-cx-muted">No</span>) },
          ]} />
      )}
    </div>
  );
}
