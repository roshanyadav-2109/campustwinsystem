import { CalendarFeed } from "@/components/calendar-feed";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { DRIVE_STATUS, istShort } from "@/lib/drive";
import { PageHeader, Section, Empty, linkCls, btnGhost } from "@/components/ui";

export const metadata = { title: "Calendar" };
export const dynamic = "force-dynamic";

type Drive = { id: number; title: string; company: string; status: string; starts_on: string | null; ends_on: string | null; deadline: string | null; venue: string | null };
type Round = { id: number; drive_id: number; name: string; company: string; mode: string; starts_at: string; ends_at: string | null; venue: string | null };
type Slot = { id: number; round_id: number; drive_id: number; starts_at: string; ends_at: string; student: string; roll: string; company: string };
type Clash = { venue: { a: number; a_name: string; b: number; b_name: string; venue: string; at: string }[]; students: { a: number; a_name: string; b: number; b_name: string; students: number }[] };
type Item = { at: string; label: string; href: string; note?: string; warn?: boolean };

const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 10);
const istTime = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(11, 16);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

// Month view (?m=YYYY-MM) with a day list (?d=YYYY-MM-DD), drive days, registration deadlines, rounds and (day view) interview slots,
// and the clashes of the month: two rounds at the same venue at once, students with two overlapping rounds of different drives.
export default async function Calendar({ searchParams }: { searchParams: Promise<{ m?: string; d?: string }> }) {
  const c = await requireOffice();
  const sp = await searchParams;
  const today = istDay(new Date().toISOString());
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : (sp.d ?? today).slice(0, 7);
  const first = `${month}-01`;
  const last = addDays(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10), -1);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : null;
  const L = loose(c.db);
  const [cal, clash] = await Promise.all([
    L.rpc("calendar", { p_org: c.org.id, p_from: first, p_to: last, p_slots: !!day }),
    L.rpc("calendar_clashes", { p_org: c.org.id, p_from: first, p_to: last }),
  ]);
  const data = (cal.data ?? { drives: [], rounds: [], slots: [] }) as { drives: Drive[]; rounds: Round[]; slots: Slot[] };
  const cl = (clash.data ?? { venue: [], students: [] }) as Clash;
  const clashRounds = new Set([...cl.venue.flatMap((x) => [x.a, x.b]), ...cl.students.flatMap((x) => [x.a, x.b])]);
  const byDay = new Map<string, Item[]>();
  const put = (d: string, i: Item) => { if (d < first || d > last) return; byDay.set(d, [...(byDay.get(d) ?? []), i]); };
  for (const d of data.drives) {
    if (d.starts_on) for (let x = d.starts_on, n = 0; x <= (d.ends_on ?? d.starts_on) && n < 40; x = addDays(x, 1), n++) put(x, { at: "", label: `Drive: ${d.title}`, href: `/office/drives/${d.id}`, note: DRIVE_STATUS[d.status] });
    if (d.deadline) put(istDay(d.deadline), { at: istTime(d.deadline), label: `Registration closes: ${d.title}`, href: `/office/drives/${d.id}` });
  }
  for (const r of data.rounds) put(istDay(r.starts_at), { at: istTime(r.starts_at), label: `${r.company}: ${r.name}`, href: `/office/drives/${r.drive_id}#round-${r.id}`, note: r.venue ?? (r.mode === "online" ? "Online" : undefined), warn: clashRounds.has(r.id) });
  for (const z of data.slots) put(istDay(z.starts_at), { at: istTime(z.starts_at), label: `Interview: ${z.roll} ${z.student}`, href: `/office/drives/${z.drive_id}#round-${z.round_id}`, note: z.company });
  for (const v of byDay.values()) v.sort((a, b) => a.at.localeCompare(b.at));
  const prev = addDays(first, -1).slice(0, 7), next = addDays(last, 1).slice(0, 7);
  const lead = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;   // Monday first
  const days: (string | null)[] = [...Array(lead).fill(null)];
  for (let x = first; x <= last; x = addDays(x, 1)) days.push(x);
  const title = new Date(first + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <div className="space-y-4">
      <PageHeader title="Calendar" sub="Drives, registration deadlines and rounds. Rounds marked ! clash (venue or students).">
        <Link href={`?m=${prev}`} className={btnGhost}>Previous</Link>
        <Link href={`?m=${today.slice(0, 7)}`} className={btnGhost}>This month</Link>
        <Link href={`?m=${next}`} className={btnGhost}>Next</Link>
        <a href={`/api/ics?org=${c.org.id}&office=1`} className={btnGhost}>Calendar file</a>
      </PageHeader>
      <CalendarFeed office />
      {(cl.venue.length > 0 || cl.students.length > 0) && (
        <Section title="Clashes this month">
          <ul className="space-y-1 text-[13.5px]">
            {cl.venue.map((x, i) => <li key={`v${i}`} className="text-cx-bad">Same venue ({x.venue}) at {istShort(x.at)}: {x.a_name} and {x.b_name}</li>)}
            {cl.students.map((x, i) => <li key={`s${i}`} className="text-cx-bad">{x.students} student{x.students === 1 ? "" : "s"} in both {x.a_name} and {x.b_name} at the same time</li>)}
          </ul>
        </Section>
      )}
      <Section title={title} flush>
        <div className="grid grid-cols-7 border-b border-cx-line text-center text-[12px] text-cx-muted">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-1.5">{d}</div>)}</div>
        <div className="grid grid-cols-7">
          {days.map((d, i) => (
            <div key={i} className={`min-h-[84px] border-b border-r border-cx-line p-1.5 text-[12px] ${d === today ? "bg-cx-raised" : ""}`}>
              {d && (
                <>
                  <Link href={`?m=${month}&d=${d}`} className={`font-medium ${d === day ? "text-cx-link" : "text-cx-text"}`}>{Number(d.slice(8))}</Link>
                  <ul className="mt-0.5 space-y-0.5">
                    {(byDay.get(d) ?? []).slice(0, 4).map((it, k) => <li key={k} className={`truncate ${it.warn ? "text-cx-bad" : "text-cx-text-2"}`}>{it.warn ? "! " : ""}{it.at ? `${it.at} ` : ""}{it.label}</li>)}
                    {(byDay.get(d) ?? []).length > 4 && <li className="text-cx-muted">+{(byDay.get(d) ?? []).length - 4} more</li>}
                  </ul>
                </>
              )}
            </div>
          ))}
        </div>
      </Section>
      {day && (
        <Section title={fmtDate(day)} flush>
          {(byDay.get(day) ?? []).length ? (
            <ul className="divide-y divide-cx-line">
              {(byDay.get(day) ?? []).map((it, k) => (
                <li key={k} className="px-5 py-2.5 text-[13.5px]"><span className="inline-block w-14 text-cx-muted">{it.at || "All day"}</span>
                  <Link href={it.href} className={it.warn ? "font-medium text-cx-bad hover:underline" : linkCls}>{it.warn ? "! " : ""}{it.label}</Link>{it.note && <span className="text-cx-muted"> · {it.note}</span>}</li>
              ))}
            </ul>
          ) : <Empty>Nothing on this day.</Empty>}
        </Section>
      )}
    </div>
  );
}
