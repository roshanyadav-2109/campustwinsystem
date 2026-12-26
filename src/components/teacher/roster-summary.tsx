import { Columns } from "@/ui/charts";

// The class at a glance above the students list (owner, 26 Dec 2026): section blocks with real column graphs, not
// progress bars: girls and boys, attendance on the last marked days, and which details are still missing.
export type AttendanceDay = { date: string; present: number; total: number };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWord = (iso: string) => `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}`;
const weekday = (iso: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()];
const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export function RosterSummary({ total, genders, marked, present, days, missing, incomplete }: {
  total: number; genders: { label: string; n: number }[]; /** today's marks */ marked: number; present: number;
  days: AttendanceDay[]; missing: { label: string; n: number }[]; /** students with at least one detail missing */ incomplete: number;
}) {
  return (
    <div className="ct-rs">
      <section>
        <h2>Students</h2>
        <p className="ct-rs-big">{total}</p>
        <Columns label="Students by gender" values height={150} empty="No gender saved yet"
          items={genders.filter((g) => g.n > 0).map((g) => ({ key: g.label, label: g.label, value: g.n }))} />
      </section>
      <section>
        <h2>Attendance today</h2>
        <p className="ct-rs-big">{marked ? `${share(present, marked)}%` : "Not marked"}</p>
        <Columns label="Present each day" values height={150} format={(n) => `${Math.round(n)}%`} empty="No attendance yet"
          items={days.slice(-5).map((d) => ({ key: d.date, label: weekday(d.date), value: share(d.present, d.total), tip: `${weekday(d.date)} ${dayWord(d.date)}: ${d.present} /${d.total} present` }))} />
      </section>
      {missing.length > 0 && (
        <section>
          <h2>Details missing</h2>
          <p className="ct-rs-big">{incomplete}</p>
          <Columns label="Students with a detail missing" values height={150} empty="Nothing missing"
            items={missing.map((m) => ({ key: m.label, label: m.label, value: m.n }))} />
        </section>
      )}
    </div>
  );
}
