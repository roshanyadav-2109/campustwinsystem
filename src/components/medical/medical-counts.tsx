import { StatCard } from "@/components/dashboards/parts";
import { getMedicalSummary } from "@/lib/data/medical";

// The principal's and management's view of health (0260): counts only, never a child's record.
export async function MedicalCountsPanel() {
  const m = await getMedicalSummary();
  if (!m) return null;
  return (
    <section className="mb-6" aria-label="Health">
      <div className="mb-2.5 text-[13px] font-semibold text-ink-900">Health {m.has_nurse ? "" : <span className="font-normal text-ink-500">· no school nurse chosen yet (Settings → Teachers)</span>}</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Children with a condition" value={m.with_conditions} sub={`of ${m.students}`} />
        <StatCard label="Health room visits" value={m.visits_month} sub={m.sent_home_month ? `${m.sent_home_month} sent home this month` : "this month"} tone={m.sent_home_month ? "watch" : "ink"} />
        <StatCard label="Checked this year" value={m.checked_this_year} sub={m.students ? `${Math.round((m.checked_this_year / m.students) * 100)}% of children` : ""} />
        <StatCard label="Vaccines due" value={m.vaccines_due} sub="next 30 days" />
      </div>
    </section>
  );
}
