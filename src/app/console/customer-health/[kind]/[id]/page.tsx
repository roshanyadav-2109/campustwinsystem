import Link from "@/components/ui/hover-link";
import { notFound } from "next/navigation";
import { can, requirePerm } from "@/lib/support";
import * as H from "@/lib/customer-health";
import { inr, dmy } from "@/lib/sales-shared";
import { ZoneHeader } from "@/components/console/table";
import { Section, btnGhost } from "@/components/console/ui";
import { MeterList } from "@/components/console/meter-list";
import { ColumnBars } from "@/components/console/column-bars";

export const metadata = { title: "Customer health" };

export default async function HealthDetail({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const u = await requirePerm("cust.health");
  const { kind, id: raw } = await params;
  const id = Number(raw);
  if (!["school", "university"].includes(kind) || !Number.isInteger(id)) notFound();
  const r = await H.get(u.email, kind, id);
  const h = r.latest;
  if (!h) notFound();
  const s = h.signals;
  // the last 12 weeks, one score per week (the latest snapshot of each week)
  const weeks = new Map<string, number>();
  for (const x of r.history ?? []) {
    const d = new Date(x.day + "T00:00:00Z");
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    weeks.set(monday, x.score);
  }
  const trend = [...weeks.entries()].slice(-12).map(([w, v]) => ({ label: new Date(w + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), value: v }));
  const fact = (k: string, v: React.ReactNode) => <div key={k} className="flex justify-between gap-4 border-b border-cx-line py-1.5 text-[13.5px] last:border-0"><span className="text-cx-muted">{k}</span><span className="text-right tabular-nums text-cx-text">{v}</span></div>;
  return (
    <div className="space-y-4">
      <ZoneHeader title={h.name} sub={`Score ${h.score} of 100${h.at_risk ? " · at risk" : ""} · ${dmy(h.day)}`}>
        {can(u, "inst.all", "inst.assigned") && <Link href={`/console/${kind}/${id}`} className={btnGhost}>Institution</Link>}
        {h.customer_id && can(u, "money.view", "golive") && <Link href={`/console/billing/customers/${h.customer_id}`} className={btnGhost}>Customer</Link>}
      </ZoneHeader>
      {h.reasons.length > 0 && (
        <Section title={h.at_risk ? "Why it is at risk" : "Worth a look"}>
          <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-cx-text">{h.reasons.map((t) => <li key={t}>{t}</li>)}</ul>
        </Section>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Score, part by part" flush>
          <MeterList rows={H.PARTS.map((p) => ({ label: `${p.label} (of ${p.max})`, value: Math.round((h.parts[p.key] / p.max) * 100) }))} max={100}
            format={(v) => `${v}%`} labelWidth={170} />
        </Section>
        <Section title="Score by week" flush><ColumnBars data={trend} height={160} /></Section>
      </div>
      <Section title="Last 30 days">
        <div className="grid gap-x-8 sm:grid-cols-2">
          {fact("Staff who signed in", `${s.staff_in.toLocaleString("en-IN")} of ${s.staff.toLocaleString("en-IN")} (${s.staff_rate}%)`)}
          {fact("Section-days with attendance", s.section_days ? `${s.section_days_marked.toLocaleString("en-IN")} of ${s.section_days.toLocaleString("en-IN")} (${s.attendance_rate}%)` : "None marked")}
          {fact("Parents and students who signed in", `${s.families_in.toLocaleString("en-IN")} of ${s.families.toLocaleString("en-IN")} (${s.family_rate}%)`)}
          {fact("Marks entered or changed", s.marks.toLocaleString("en-IN"))}
          {fact("Students on roll", s.students.toLocaleString("en-IN"))}
          {fact("Campuses", s.campuses)}
          {fact("Overdue", s.restricted ? "Access restricted" : s.overdue > 0 ? `${inr(s.overdue)}, ${s.overdue_days} days` : "Nothing")}
          {fact("Open tickets", `${s.tickets_open}${s.tickets_urgent ? ` (${s.tickets_urgent} urgent)` : ""}`)}
          {fact("Onboarding", s.onboarding ? `${s.onboarding === "done" ? "Done" : s.onboarding === "paused" ? "Paused" : "In progress"}, ${s.onboarding_pct ?? 0}%${s.onboarding_late ? `, ${s.onboarding_late} days late` : ""}` : "Not tracked")}
          {fact("Live for", s.live_days != null ? `${s.live_days} days` : "-")}
        </div>
      </Section>
    </div>
  );
}
