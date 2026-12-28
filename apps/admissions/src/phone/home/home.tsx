import Link from "next/link";
import type { Dash } from "@/components/dash/dashboard";
import { ActionMark, Dial, Letter, SourceMark, StageChip } from "@/components/dash/marks";
import { FilterBox } from "@/components/dash/filter-box";
import { btnPrimary } from "@/components/ui";
import { STAGE_NAME } from "@/lib/leads";
import { PhoneGroup, PhoneRow, PhoneStrip } from "@/phone/list";

const all = "text-[13.5px] font-medium text-cx-link";
const ROAD: [string, string][] = [["new", "Enquiries"], ["contacted", "Contacted"], ["interested", "Interested"], ["visited", "Visited"], ["applied", "Applied"], ["admitted", "Admitted"]];

// Home on a phone: what is waiting now, who to call, then how the year is going.
export function PhoneHome({ d, canAdd, head, year }: { d: Dash; canAdd: boolean; head: boolean; year?: React.ReactNode }) {
  const road = ROAD.map(([k, t]) => [t, d.reached[k] ?? 0] as [string, number]), most = Math.max(1, ...road.map(([, n]) => n));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3"><h1 className="text-[22px] font-semibold tracking-[-0.02em]">Today</h1><span className="ml-auto">{year}</span>{canAdd && <Link href="/leads/new" className={btnPrimary}>Add enquiry</Link>}</div>
      <PhoneStrip items={[
        { label: "New", value: d.today, colour: "#2b4fd8", href: "/leads" },
        { label: "Late calls", value: d.late, colour: "#d1293d", href: "/queue" },
        ...(head ? [{ label: "No counsellor", value: d.unassigned, colour: "#b45309", href: "/leads?owner=none" }] : []),
      ]} />
      {d.callFirst.length > 0 && (
        <PhoneGroup title="Call first">
          {d.callFirst.map((c) => <PhoneRow key={c.id} href={`/leads/${c.id}`} name={c.name} small={<span>{c.why}</span>} end={<Dial value={c.score} />} />)}
        </PhoneGroup>
      )}
      {d.follow.length > 0 && (
        <PhoneGroup title="Follow-ups" right={<Link href="/queue" className={all}>View all</Link>}>
          {d.follow.map((f) => <PhoneRow key={f.id} href={`/leads/${f.id}`} name={f.name} mark={<ActionMark kind={f.kind} size={42} />} small={<span>{f.text}</span>} end={<span className={f.late ? "font-medium text-cx-bad" : "text-cx-muted"}>{f.when}</span>} />)}
        </PhoneGroup>
      )}
      <PhoneGroup title="Latest enquiries" right={<Link href="/leads" className={all}>View all</Link>}>
        {d.latest.map((l) => <PhoneRow key={l.id} href={`/leads/${l.id}`} name={l.name} mark={<Letter name={l.name} size={42} />} small={<>{l.source && <SourceMark kind={l.source.kind} name={l.source.name} size={14} />}<span>{l.programme ?? "Programme not chosen"}</span></>} end={<StageChip stage={l.stage}>{STAGE_NAME[l.stage]}</StageChip>} />)}
        {!d.latest.length && <li className="px-4 py-8 text-center text-[14px] text-cx-muted">No enquiries yet</li>}
      </PhoneGroup>
      <section className="edge rounded-xl bg-white p-4">
        <h2 className="mb-3 text-[15.5px] font-semibold tracking-[-0.01em]">Enquiry to admission</h2>
        <div className="mb-4 grid grid-cols-2 gap-2">{d.filters.map((f) => <FilterBox key={f.name} {...f} />)}</div>
        <ul className="space-y-2.5">
          {road.map(([t, n], i) => (
            <li key={t} className="grid grid-cols-[78px_minmax(0,1fr)_44px] items-center gap-2.5 text-[13.5px]"><span>{t}</span>
              <span aria-hidden="true" className="h-[18px] rounded bg-[#eef3fb]"><span className={`block h-full rounded ${i === road.length - 1 ? "bg-[#16a765]" : "bg-cx-blue"}`} style={{ width: `${Math.max(n ? 2 : 0, (n / most) * 100)}%` }} /></span>
              <b className="text-right font-semibold tabular-nums">{n.toLocaleString("en-IN")}</b></li>
          ))}
        </ul>
      </section>
      <PhoneGroup title="Where they come from" right={<Link href="/reports" className={all}>View all</Link>}>
        {d.sources.slice(0, 5).map((s) => <PhoneRow key={s.id} name={s.name} mark={<SourceMark kind={s.kind} name={s.name} size={24} />} small={<span>{s.applied} applied, {s.admitted} admitted</span>} end={<b className="text-[16px] font-semibold tabular-nums">{s.leads}</b>} />)}
      </PhoneGroup>
    </div>
  );
}
