import Link from "@/components/ui/hover-link";
import type { ConsoleUser } from "@/lib/support";
import * as O from "@/lib/onboarding";
import { dmy } from "@/lib/sales-shared";
import { ZoneHeader, ConsoleTable, Kpi, kpiStrip } from "@/components/console/table";
import { StartTracking } from "@/components/console/onboarding-forms";

const days = (iso: string) => Math.round((new Date(iso + "T00:00:00+05:30").getTime() - Date.now()) / 86400000);

export function Progress({ pct, label }: { pct: number; label: string }) {
  return (
    <span className="flex min-w-[120px] items-center gap-2">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-cx-raised" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
        <span className="block h-full rounded-full bg-cx-text" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-9 text-right tabular-nums text-cx-text">{pct}%</span>
    </span>
  );
}

/** The institutions in onboarding (or done), with % done. */
export async function OnboardingList({ u, done }: { u: ConsoleUser; done: boolean }) {
  const r = await O.list(u.email, null);
  const all = r.rows ?? [];
  const rows = all.filter((x) => (x.status === "done") === done);
  const open = all.filter((x) => x.status !== "done");
  const late = open.filter((x) => x.target_golive && !x.live && days(x.target_golive) < 0);
  return (
    <div className="space-y-4">
      <ZoneHeader title={done ? "Onboarding done" : "In onboarding"} sub={done ? undefined : "Each new institution's set-up checklist and onboarding tasks. % done counts both."} />
      {!done && (
        <div className={kpiStrip}>
          <Kpi label="In onboarding" value={open.length} />
          <Kpi label="Not live yet" value={open.filter((x) => !x.live).length} />
          <Kpi label="Past target date" value={late.length} />
          <Kpi label="Open blockers" value={open.reduce((n, x) => n + x.blockers, 0)} />
          <Kpi label="Tasks overdue" value={open.reduce((n, x) => n + x.tasks_overdue, 0)} />
        </div>
      )}
      <ConsoleTable rows={rows} rowKey={(x) => x.id} empty={done ? "No onboarding finished yet." : "No institution in onboarding. An accepted quote starts one."}
        columns={[
          { key: "n", label: "Institution", render: (x) => <span><Link href={`/console/onboarding/${x.id}`} className="font-medium text-cx-link hover:underline">{x.name}</Link>
            <span className="block text-[12px] text-cx-muted">{x.live ? `Live since ${dmy(x.went_live_on)}` : "Not live yet"}{x.status === "paused" ? " · Paused" : ""}{x.signed_off_on ? ` · Signed off ${dmy(x.signed_off_on)}` : ""}</span></span> },
          { key: "o", label: "Owner", render: (x) => x.owner?.name ?? <span className="text-cx-muted">Not assigned</span> },
          { key: "p", label: "Done", width: "180px", render: (x) => <span><Progress pct={x.pct} label={`${x.name}: onboarding done`} />
            <span className="block text-[12px] text-cx-muted">Checklist {x.checklist_done}/{x.checklist} · tasks {x.tasks_done}/{x.tasks}</span></span> },
          { key: "t", label: "Target go-live", render: (x) => x.target_golive
            ? <span>{dmy(x.target_golive)}{!x.live && days(x.target_golive) < 0 && <strong className="block text-[12px] text-cx-bad">{-days(x.target_golive)} days late</strong>}</span>
            : <span className="text-cx-muted">Not set</span> },
          { key: "x", label: "Next", render: (x) => x.next ? <span>{x.next.title}<span className="block text-[12px] text-cx-muted">{x.next.scheduled_at ? dmy(x.next.scheduled_at) : x.next.due_on ? `due ${dmy(x.next.due_on)}` : "no date"}</span></span> : <span className="text-cx-muted">-</span> },
          { key: "b", label: "Blockers", align: "right", render: (x) => (x.blockers ? <strong className="text-cx-bad">{x.blockers}</strong> : "0") },
          { key: "d", label: "Overdue", align: "right", render: (x) => (x.tasks_overdue ? <strong className="text-cx-text">{x.tasks_overdue}</strong> : "0") },
        ]} />
      {!done && r.can_manage && (r.untracked ?? []).length > 0 && (
        <div className="rounded-[10px] border border-cx-line bg-cx-card p-4"><StartTracking untracked={r.untracked ?? []} /></div>
      )}
    </div>
  );
}
