import Link from "next/link";
import { messScope, MEALS, MEAL_LABEL } from "@/lib/mess/data";
import { addDays, fmtDate, fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, btnGhost } from "@/components/ui";
import { MessFrame, NoMess } from "../parts";

export const metadata = { title: "Meal feedback" };

type Meals = { day: string; meal: string; n: number; avg: number };
type Line = { day: string; meal: string; rating: number; note: string };
const WORDS = ["", "Bad", "Poor", "Fair", "Good", "Very good"];

// What boarders said about the meals (rated in CampusTwin): one day, the week ending on it, and their lines without names.
export default async function Feedback({ searchParams }: { searchParams: Promise<{ m?: string; day?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Meal feedback" /><NoMess /></>;
  const today = todayIST();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") && sp.day! <= today ? sp.day! : today;
  const { data, error } = await s.ldb.rpc("ops_mess_feedback", { p_mess: s.mess.unit_id, p_day: day });
  const d = (data ?? { meals: [], notes: [] }) as { meals: Meals[]; notes: Line[] };
  const days = Array.from({ length: 7 }, (_, i) => addDays(day, -i));
  const cell = (on: string, meal: string) => {
    const x = d.meals.find((m) => m.day === on && m.meal === meal);
    return x ? <><span className="font-medium text-cx-text">{Number(x.avg).toFixed(1)}</span> <span className="text-cx-muted">from {x.n}</span></> : "";
  };
  const href = (on: string) => `/mess/feedback${s.qs}&day=${on}`;
  return (
    <>
      <PageHeader title="Meal feedback">
        <Link className={btnGhost} href={href(addDays(day, -7))}>Week before</Link>
        {day < today && <Link className={btnGhost} href={href(addDays(day, 7) > today ? today : addDays(day, 7))}>Week after</Link>}
      </PageHeader>
      <MessFrame s={s} at="/feedback" />
      <div className="space-y-4">
        <Section title="Out of 5" flush>
          {error ? <Empty>The feedback could not be loaded.</Empty> : d.meals.length === 0 ? <Empty>No meals rated in these seven days. Boarders rate them in CampusTwin.</Empty> : (
            <Table head={[{ label: "Day" }, ...MEALS.map(([, l]) => ({ label: l }))]}>
              {days.map((on) => (
                <tr key={on}><td className={`${td} whitespace-nowrap`}>{fmtShort(on)}</td>{MEALS.map(([k]) => <td key={k} className={`${td} tabular-nums`}>{cell(on, k)}</td>)}</tr>
              ))}
            </Table>
          )}
        </Section>
        {d.notes.length > 0 && (
          <Section title="What they wrote" flush>
            <Table head={[{ label: "Day" }, { label: "Meal" }, { label: "Rating" }, { label: "Line" }]}>
              {d.notes.map((n, i) => (
                <tr key={i}><td className={`${td} whitespace-nowrap`}>{fmtDate(n.day)}</td><td className={td}>{MEAL_LABEL[n.meal]}</td><td className={td}>{WORDS[n.rating]}</td><td className={td}>{n.note}</td></tr>
              ))}
            </Table>
          </Section>
        )}
      </div>
    </>
  );
}
