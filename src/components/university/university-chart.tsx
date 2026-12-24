"use client";
import { Facts } from "@/components/student/record-list";
import { Btn } from "@/ui/parts";
import { downloadPdf } from "@/lib/pdf";

export type UniChart = { university: string; central: { title: string; holder: string; acting: boolean }[];
  campuses: { campus: string; positions: { title: string; holder: string; acting: boolean }[]; deans: number; heads: number }[] };
const who = (p: { title: string; holder: string; acting: boolean }) => `${p.title}: ${p.holder}${p.acting ? " (acting)" : ""}`;

// The university from the top: the central positions, then each campus with its heads.
export function UniversityChart({ chart }: { chart: UniChart | null }) {
  if (!chart) return null;
  const print = () => void downloadPdf({ filename: `${chart.university} chart`, title: "Organisation chart", meta: [chart.university], school: chart.university,
    blocks: [{ kind: "text", heading: "University", lines: chart.central.length ? chart.central.map(who) : ["No university-wide positions yet"] },
      ...chart.campuses.map((c) => ({ kind: "text" as const, heading: c.campus, lines: [...c.positions.map(who), `${c.deans} dean${c.deans === 1 ? "" : "s"}, ${c.heads} heads of department`] }))] });
  return (
    <div className="space-y-7">
      <Btn icon="print" onClick={print}>Print the chart</Btn>
      <section><h3 className="mb-2 text-[16px] font-semibold">University</h3>{chart.central.length ? <Facts facts={chart.central.map((p) => [p.title, `${p.holder}${p.acting ? " (acting)" : ""}`])} /> : <p>No university-wide positions yet. Add them in Settings, Positions.</p>}</section>
      {chart.campuses.map((c) => <section key={c.campus}><h3 className="mb-2 text-[16px] font-semibold">{c.campus}</h3><Facts facts={[...c.positions.map((p): [string, string] => [p.title, `${p.holder}${p.acting ? " (acting)" : ""}`]), ["Deans", c.deans], ["Heads of department", c.heads]]} />{!c.positions.length && <p className="mt-2">No heads recorded.</p>}</section>)}
    </div>
  );
}
