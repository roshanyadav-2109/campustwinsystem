import Link from "next/link";
import { messScope, MEAL_LABEL, DIET_LABEL } from "@/lib/mess/data";
import { addDays, fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnGhost } from "@/components/ui";
import { Bars, Card, Columns } from "@/components/charts";
import { MessFrame, NoMess } from "../parts";

export const metadata = { title: "Mess counts" };

type C = { meal: string; diet: string; planned: number; away: number; skipped: number; expected: number; served: number; sick: number; guests: number };

// Head count for a day, by meal and diet: how much to cook (expected) and how many were served.
export default async function Counts({ searchParams }: { searchParams: Promise<{ m?: string; day?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Counts" /><NoMess /></>;
  const today = todayIST();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today;
  const { data } = await s.ldb.rpc("mess_counts", { p_mess: s.mess.unit_id, p_day: day });
  const rows = (data ?? []) as C[];
  const tot = (k: "away" | "skipped" | "sick" | "guests" | "served" | "expected", meal?: string) => rows.filter((r) => !meal || r.meal === meal).reduce((t, r) => t + Number(r[k] ?? 0), 0);
  const meals = [...new Set(rows.map((r) => r.meal))].map((m) => ({ label: MEAL_LABEL[m] ?? m, a: tot("served", m), b: tot("expected", m) })).filter((m) => m.a || m.b);
  return (
    <>
      <PageHeader title="Counts" sub={`${fmtShort(day)}. Expected = on the plan, not away on a hostel pass and not skipped. Days ahead count approved passes too.`}>
        <Link href={`/mess/counts${s.qs}&day=${addDays(day, -1)}`} className={btnGhost}>Day before</Link>
        <Link href={`/mess/counts${s.qs}&day=${addDays(day, 1)}`} className={btnGhost}>Next day</Link>
      </PageHeader>
      <MessFrame s={s} at="/counts" />
      {meals.length > 0 && (
        <div className="mb-6 grid items-start gap-4 lg:grid-cols-2">
          <Card title="Served against expected"><Columns rows={meals} a="Served" b="Expected" label="Meals" /></Card>
          <Card title="Away, skipped, sick, guests">
            <Bars label="Meals of the day" rows={[{ label: "Away on a pass", v: tot("away") }, { label: "Skipped", v: tot("skipped") }, { label: "Sick meals", v: tot("sick") }, { label: "Guests", v: tot("guests") }]} />
          </Card>
        </div>
      )}
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Meal" }, { label: "Diet" }, { label: "On plan", right: true }, { label: "Away", right: true }, { label: "Skipped", right: true },
            { label: "Expected", right: true }, { label: "Served", right: true }, { label: "Sick meals", right: true }, { label: "Guests", right: true }]}>
            {rows.map((r, i) => (
              <tr key={i} className={r.diet === "all" ? "font-medium" : ""}>
                <td className={td}>{r.diet === "all" || i === 0 || rows[i - 1].meal !== r.meal ? MEAL_LABEL[r.meal] : ""}</td>
                <td className={td}>{r.diet === "all" ? "Guests" : DIET_LABEL[r.diet] ?? r.diet}</td>
                {[r.planned, r.away, r.skipped, r.expected, r.served, r.sick, r.guests].map((n, j) => <td key={j} className={`${td} tabular-nums`}>{n || ""}</td>)}
              </tr>
            ))}
          </Table>
        ) : <Empty>Nobody is on this mess&apos;s plan for that day.</Empty>}
      </Section>
    </>
  );
}
