import Link from "@/components/ui/hover-link";
import { StatCard } from "@/components/dashboards/parts";
import { getHealthRoomToday } from "@/lib/data/medical";
import { HealthRoomDesk } from "@/components/medical/health-room";

// India time, written out by hand so server and browser agree
const hhmm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000); const h = d.getUTCHours(); return `${String(h % 12 || 12).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

// The school nurse's home: the health room today, then the jobs they come here to do.
export async function HealthRoomHome() {
  const t = await getHealthRoomToday();
  if (!t) return <p className="text-[14px] text-ink-700">The health room is for the school nurse.</p>;
  return (
    <div className="space-y-5">
      <section aria-label="Health room today">
        <div className="mb-2.5 text-[13px] font-semibold text-ink-900">Health room today</div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard label="Visits today" value={t.visits_today} sub={t.sent_home_today ? `${t.sent_home_today} sent home` : "none sent home"} tone={t.sent_home_today ? "watch" : "ink"} />
          <StatCard label="Medicines due" value={t.medicines_due} sub="doses not yet recorded" tone={t.medicines_due ? "watch" : "ink"} href="/dashboard/health-room#medicines" />
          <StatCard label="Care plans" value={t.care_plans} sub="children with a condition" />
          <StatCard label="Checkups due" value={t.checkups_due} sub="no checkup in a year" tone={t.checkups_due ? "watch" : "ink"} />
          <StatCard label="Vaccines due" value={t.vaccines_due} sub={t.fitness_expiring ? `${t.fitness_expiring} sports fitness ending` : "next 30 days"} />
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <HealthRoomDesk />
        <section className="rounded-sm border border-hair bg-surface p-4">
          <h2 className="mb-2 text-[15px] font-semibold text-ink-900">Visits today</h2>
          {t.today.length ? <ul className="space-y-1.5 text-[13px]">{t.today.map((v, i) => (
            <li key={i}><span className="tabular text-ink-500">{hhmm(v.at)}</span> · <Link href={`/dashboard/health-room/${v.student_id}`} className="font-medium text-[#0F6CBD] hover:underline">{v.name}</Link>
              <span className="text-ink-500"> {v.class}</span> · {v.complaint}{v.action ? ` — ${v.action}` : ""}{v.sent_home ? <span className="ml-1 text-down">(sent home)</span> : null}</li>
          ))}</ul> : <p className="text-[13px] text-ink-500">No visits yet today.</p>}
        </section>
      </div>
      <section className="rounded-sm border border-hair bg-surface p-4">
        <h2 className="mb-2 text-[15px] font-semibold text-ink-900">Children with care plans</h2>
        {t.plans.length ? <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2">{t.plans.map((p) => (
          <li key={p.student_id}><Link href={`/dashboard/health-room/${p.student_id}`} className="font-medium text-[#0F6CBD] hover:underline">{p.name}</Link> <span className="text-ink-500">{p.class}</span> · {p.conditions}</li>
        ))}</ul> : <p className="text-[13px] text-ink-500">No care plans recorded.</p>}
      </section>
    </div>
  );
}
