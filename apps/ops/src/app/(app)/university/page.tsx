import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td } from "@/components/ui";

export const metadata = { title: "All campuses" };

type Campus = {
  id: number; name: string; slug: string; units: number; hostel_residents: number | null; mess_units: number | null; buses_running: number | null;
  library_overdue: number | null; visitors_today: number | null; items_low: number | null; maintenance_open: number | null; maintenance_late: number | null; assets: number | null;
};
type Overview = { university: { id: number; name: string } | null; areas: string[]; campuses: Campus[] };

const COLS: { key: keyof Campus; label: string; area: string[] }[] = [
  { key: "hostel_residents", label: "Hostel residents", area: ["hostel"] },
  { key: "mess_units", label: "Messes", area: ["mess"] },
  { key: "buses_running", label: "Buses running", area: ["transport"] },
  { key: "library_overdue", label: "Library overdue", area: ["library"] },
  { key: "visitors_today", label: "Visitors today", area: ["front_desk", "gate"] },
  { key: "items_low", label: "Stock below minimum", area: ["inventory"] },
  { key: "maintenance_open", label: "Repairs open", area: ["facilities"] },
  { key: "maintenance_late", label: "Repairs late", area: ["facilities"] },
  { key: "assets", label: "Assets", area: ["assets"] },
];

// University-level heads (0421): every campus of the university at a glance, read only, only the areas they head.
// Work itself stays campus by campus (switch campus in the top bar).
export default async function UniversityPage() {
  const ctx = await getOpsCtx();
  if (!ctx.school.universityId) redirect("/home");
  const { data } = await loose(ctx.db).rpc("opsg_university_overview");
  const o = data as Overview | null;
  if (!o) {
    return (
      <>
        <PageHeader title="All campuses" />
        <Section><Empty>Only university-level heads see every campus here: a university central admin, or someone holding a university-wide Operations position (for example Operations Head or Facilities Manager with university scope).</Empty></Section>
      </>
    );
  }
  const cols = COLS.filter((c) => c.area.some((a) => o.areas.includes(a)));
  return (
    <>
      <PageHeader title="All campuses" sub={`${o.university?.name ?? "University"}: figures for the areas you head. Read only; open a campus from the campus switch to work in it.`} />
      <Section flush>
        <Table head={[{ label: "Campus" }, { label: "Units", right: true }, ...cols.map((c) => ({ label: c.label, right: true }))]}>
          {o.campuses.map((c) => (
            <tr key={c.id}>
              <td className={td}><span className="text-cx-text">{c.name}</span>{c.id === ctx.school.id && <span className="ml-1.5 text-[12px] text-cx-muted">this campus</span>}</td>
              <td className={`${td} text-right tabular-nums`}>{c.units}</td>
              {cols.map((k) => <td key={k.key} className={`${td} text-right tabular-nums ${k.key === "maintenance_late" && Number(c[k.key]) > 0 ? "text-cx-bad" : ""}`}>{c[k.key] ?? ""}</td>)}
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}
