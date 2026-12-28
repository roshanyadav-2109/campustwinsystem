import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Empty, Section } from "@/components/ui";
import { Face, SourceMark, StageChip } from "@/components/dash/marks";
import { LOST_NAME, STAGE_NAME } from "@/lib/leads";
import type { Funnel } from "@/lib/funnel";
import { BarRows, pct, rupees } from "@/app/(app)/reports/parts";
import { Bar, Round } from "@/phone/selection/act-row";

/** The funnel on a phone. */
export function PhoneOverview({ f, kindOf }: { f: Funnel; kindOf: (name: string) => string }) {
  const lost = Object.entries(f.lost).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-4">
      <Section title="Where they are now">
        <BarRows rows={["new", "contacted", "interested", "visit_booked", "visited", "applied", "offered", "admitted"].map((s) => ({ key: s, label: <StageChip stage={s}>{STAGE_NAME[s]}</StageChip>, value: f.stages[s] ?? 0 }))} />
      </Section>
      <Section title="Why they were lost">
        {lost.length ? <BarRows wide colour="#fb4766" rows={lost.map(([k, v]) => ({ key: k, label: LOST_NAME[k] ?? k, value: v }))} /> : <Empty>None lost</Empty>}
      </Section>
      <PhoneGroup title="Sources">
        {f.sources.map((s) => (
          <PhoneRow key={s.name} name={s.name} mark={<Round><SourceMark kind={kindOf(s.name)} name={s.name} size={22} /></Round>}
            small={<span>{s.leads} enquiries, {s.applied} applied</span>} end={<><b className="text-[15px] tabular-nums text-[#0f7f50]">{s.admitted}</b><span className="text-cx-muted">{s.cost != null && s.admitted ? `${rupees(s.cost / s.admitted)} each` : "admitted"}</span></>} />
        ))}
      </PhoneGroup>
      <PhoneGroup title="Counsellors">
        {f.counsellors.map((c) => (
          <PhoneRow key={c.user_id ?? "none"} name={c.user_id ? c.name : "Nobody yet"} mark={<Face name={c.user_id ? c.name : "?"} size={42} />}
            small={<span>{c.leads} enquiries, {pct(c.applied, c.leads)} applied</span>} end={<><b className={`text-[15px] tabular-nums ${c.overdue ? "text-cx-bad" : "text-[#0f7f50]"}`}>{c.overdue}</b><span className="text-cx-muted">overdue</span></>} />
        ))}
      </PhoneGroup>
      <Section title="Seats applied for">
        <ul className="space-y-3">{f.programmes.map((p) => <li key={p.code} className="text-[13.5px] font-medium">{p.name}{p.intake ? <Bar value={p.applied} of={p.intake} /> : <span className="float-right tabular-nums">{p.applied}</span>}</li>)}</ul>
      </Section>
    </div>
  );
}
