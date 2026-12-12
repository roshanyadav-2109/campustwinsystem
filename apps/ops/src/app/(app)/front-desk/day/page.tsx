import Link from "next/link";
import { gateScope, DESK_TABS } from "@/lib/frontdesk/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, btnGhost } from "@/components/ui";
import { PrintButton } from "@/lib/purchase/print-button";
import { fmtTime } from "@/lib/format";

export const metadata = { title: "Visitors: day report" };

const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const stay = (a: string, b: string | null) => {
  if (!b) return null;
  const m = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim();
};

function Bars({ items, total }: { items: [string, number][]; total: number }) {
  return (
    <ul className="space-y-1.5">
      {items.map(([k, n]) => (
        <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-[13px]">
          <span className="truncate text-cx-text-2">{k}</span><span className="tabular-nums text-cx-text">{n}</span>
          <span className="col-span-2 h-1.5 rounded bg-cx-line"><span className="block h-1.5 rounded bg-[#2f6fed]" style={{ width: `${(n / Math.max(1, total)) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

// Every visitor of one day at one desk or gate (0868 opsg_visitors_day, India time): totals, busy hours, purposes, and the full list
// with the guard's photo. Desk staff, heads and read-only viewers of the desk see it; phone and ID stay on the Visitors tab.
export default async function DayReport({ searchParams }: { searchParams: Promise<{ u?: string; d?: string; g?: string }> }) {
  const sp = await searchParams;
  const s = await gateScope(sp, "desk");
  if (!s.unit) return (<><PageHeader title="Day report" /><Section><Empty>No front desk is assigned to you yet.</Empty></Section></>);
  const today = todayIst();
  const day = sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) && !Number.isNaN(Date.parse(sp.d)) && sp.d <= today ? sp.d : today;
  const { data } = await s.ldb.rpc("opsg_visitors_day", { p_unit: s.unit.id, p_day: day });
  let rows = (data ?? []) as { id: number; name: string; purpose: string | null; meeting: string | null; badge_no: string | null; in_at: string; out_at: string | null; has_photo: boolean; in_gate: string | null; out_gate: string | null }[];
  // per-gate counts (0987) come from every visitor of the day; the filter narrows the list and the charts
  const allRows = rows;
  const gateCounts = new Map<string, number>();
  allRows.forEach((r) => gateCounts.set(r.in_gate ?? "No tablet", (gateCounts.get(r.in_gate ?? "No tablet") ?? 0) + 1));
  const gate = sp.g && gateCounts.has(sp.g) ? sp.g : "";

  if (gate) rows = rows.filter((r) => (r.in_gate ?? "No tablet") === gate);
  const inside = rows.filter((r) => !r.out_at).length;
  const stays = rows.filter((r) => r.out_at).map((r) => (Date.parse(r.out_at!) - Date.parse(r.in_at)) / 60000);
  const avg = stays.length ? Math.round(stays.reduce((a, b) => a + b, 0) / stays.length) : null;
  const hourOf = (iso: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date(iso)));
  const byHour = new Map<number, number>();
  rows.forEach((r) => byHour.set(hourOf(r.in_at), (byHour.get(hourOf(r.in_at)) ?? 0) + 1));
  const hours = [...byHour.keys()].sort((a, b) => a - b);
  const span = hours.length ? Array.from({ length: hours[hours.length - 1] - hours[0] + 1 }, (_, i) => hours[0] + i) : [];
  const peak = Math.max(1, ...byHour.values());
  const tally = (k: "purpose" | "meeting") => {
    const m = new Map<string, number>();
    rows.forEach((r) => { const v = (r[k] ?? "").trim() || "Not given"; m.set(v, (m.get(v) ?? 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  };
  const label = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const base = `/front-desk/day${s.qs}${gate ? `&g=${encodeURIComponent(gate)}` : ""}`;

  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Day report" sub={label}><PrintButton /></PageHeader>
        <UnitSwitch units={s.units} current={s.unit.id} base="/front-desk/day" label="Desk" />
        <SectionTabs items={DESK_TABS(s.ctx.school.higherEd)} at="/front-desk/day" qs={s.qs} />
        <form method="get" action="/front-desk/day" className="mb-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="u" value={s.unit.id} />
          <Link href={`${base}&d=${shift(day, -1)}`} className={btnGhost}>Previous day</Link>
          <input type="date" name="d" defaultValue={day} max={today} aria-label="Day" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1.5 text-[13.5px]" />
          <button type="submit" className={btnGhost}>Show</button>
          {day < today && <Link href={`${base}&d=${shift(day, 1)}`} className={btnGhost}>Next day</Link>}
        </form>
        {gateCounts.size > 1 || (gateCounts.size === 1 && !gateCounts.has("No tablet")) ? (
          <form method="get" action="/front-desk/day" className="mb-4 flex flex-wrap items-end gap-2">
            <input type="hidden" name="u" value={s.unit.id} /><input type="hidden" name="d" value={day} />
            <select name="g" defaultValue={gate} aria-label="Gate" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1.5 text-[13.5px]">
              <option value="">All gates</option>{[...gateCounts.keys()].map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <button type="submit" className={btnGhost}>Show</button>
          </form>
        ) : null}
      </div>
      <p className="mb-3 hidden text-[15px] font-semibold print:block">{s.unit.name}: visitors on {label}{gate ? `, ${gate}` : ""}</p>
      <div className={kpiStrip}>
        <Kpi label="Visitors" value={rows.length} sub={day === today ? `${inside} inside now` : inside ? `${inside} not signed out` : "all signed out"} />
        <Kpi label="With photo" value={rows.filter((r) => r.has_photo).length} />
        <Kpi label="Average stay" value={avg == null ? "—" : avg < 60 ? `${avg} min` : `${Math.floor(avg / 60)} h ${avg % 60} min`} />
      </div>
      {!rows.length ? <Section><Empty>No visitors on this day.</Empty></Section> : (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Section title="Visitors by hour">
              <div className="flex h-32 items-end gap-1">
                {span.map((h) => (
                  <div key={h} className="flex flex-1 flex-col items-center gap-1" title={`${byHour.get(h) ?? 0} at ${h}:00`}>
                    <span className="text-[11px] tabular-nums text-cx-muted">{byHour.get(h) || ""}</span>
                    <span className="w-full rounded-t bg-[#2f6fed]" style={{ height: `${((byHour.get(h) ?? 0) / peak) * 88}px` }} />
                    <span className="text-[11px] text-cx-muted">{h}</span>
                  </div>
                ))}
              </div>
            </Section>
            <Section title="Purpose"><Bars items={tally("purpose")} total={rows.length} /></Section>
            <Section title="To meet"><Bars items={tally("meeting")} total={rows.length} /></Section>
            {gateCounts.size > 1 && <Section title="By gate"><Bars items={[...gateCounts.entries()].sort((a, b) => b[1] - a[1])} total={allRows.length} /></Section>}
          </div>
          <Section flush title="All visitors" desc="Photos are kept 90 days.">
            <Table head={[{ label: "Visitor" }, { label: "Purpose" }, { label: "Gate" }, { label: "Badge" }, { label: "In" }, { label: "Out" }, { label: "Stayed" }]}>
              {rows.map((v) => (
                <tr key={v.id}>
                  <td className={td}>
                    {v.has_photo && (
                      <a href={`/api/visitor-photo/${v.id}`} target="_blank" rel="noopener" className="mr-2 inline-block align-middle">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/visitor-photo/${v.id}`} alt={`Photo of ${v.name}`} title={v.in_gate ? `${v.name}, ${v.in_gate}` : undefined} loading="lazy" className="h-10 w-10 rounded object-cover" />
                      </a>
                    )}
                    <span className="font-medium text-cx-text">{v.name}</span>
                  </td>
                  <td className={td}>{[v.purpose, v.meeting ? `to meet ${v.meeting}` : null].filter(Boolean).join(", ") || "—"}</td>
                  <td className={td}>{v.in_gate ?? "—"}{v.out_gate && v.out_gate !== v.in_gate ? <span className="block text-[12px] text-cx-muted">out: {v.out_gate}</span> : null}</td>
                  <td className={td}>{v.badge_no ?? "—"}</td>
                  <td className={`${td} tabular-nums`}>{fmtTime(v.in_at)}</td>
                  <td className={`${td} tabular-nums`}>{v.out_at ? fmtTime(v.out_at) : <span className="text-cx-muted">not signed out</span>}</td>
                  <td className={`${td} tabular-nums`}>{stay(v.in_at, v.out_at) ?? "—"}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </>
      )}
    </>
  );
}
