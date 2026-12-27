import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Table, td, linkCls } from "@/components/ui";
import { Bars, Card } from "@/components/charts";

export const metadata = { title: "Group" };

type N = Record<string, number>;
type Campus = {
  member_org: string; label: string; name: string; head_office: boolean; school_id: number | null; slug: string | null; can_open: boolean;
  areas: string[];
  visitors: N | null; gate: N | null; hostel: N | null; purchase: N | null; store: N | null; transport: N | null; repairs: N | null;
};
type Overview = { group: { id: number; name: string; owner: string }; today: string; campuses: Campus[] };
type Block = "visitors" | "gate" | "hostel" | "purchase" | "store" | "transport" | "repairs";

// One table per area; a campus that has the area switched off is left out of that table.
const SECTIONS: { title: string; desc: string; parts: { block: Block; key: string; label: string; bad?: boolean }[] }[] = [
  { title: "Front desk and gate today", desc: "Visitors signed in today and still inside; gate movements today.", parts: [
    { block: "visitors", key: "today", label: "Visitors" }, { block: "visitors", key: "inside", label: "Still inside" },
    { block: "gate", key: "in", label: "Gate in" }, { block: "gate", key: "out", label: "Gate out" }, { block: "gate", key: "flagged", label: "Flagged", bad: true },
  ] },
  { title: "Hostel", desc: "Beds in rooms and residents allotted today.", parts: [
    { block: "hostel", key: "beds", label: "Beds" }, { block: "hostel", key: "residents", label: "Residents" },
  ] },
  { title: "Purchase and store", desc: "Purchase requests waiting for approval or to be ordered; store items at or below the minimum.", parts: [
    { block: "purchase", key: "pending", label: "Awaiting approval" }, { block: "purchase", key: "to_order", label: "To order" },
    { block: "store", key: "items", label: "Store items" }, { block: "store", key: "low", label: "At or below minimum", bad: true },
  ] },
  { title: "Transport", desc: "Students on a route this year, routes in use, buses running now.", parts: [
    { block: "transport", key: "riders", label: "Riders" }, { block: "transport", key: "routes", label: "Routes" }, { block: "transport", key: "running", label: "Buses running" },
  ] },
  { title: "Repairs", desc: "Repair requests not yet done, and those past their time.", parts: [
    { block: "repairs", key: "open", label: "Open" }, { block: "repairs", key: "late", label: "Late", bad: true },
  ] },
];
const num = "tabular-nums";
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "");

// Head office view (0879): every campus of the trust group at a glance, read only. Work stays campus by campus.
export default async function GroupPage({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const ctx = await getOpsCtx();
  if (!ctx.trustGroups.length) redirect("/home");
  const want = Number((await searchParams).g);
  const group = ctx.trustGroups.find((g) => g.id === want) ?? ctx.trustGroups[0];
  const { data } = await loose(ctx.db).rpc("ops_group_overview", { p_group: group.id });
  const o = data as Overview | null;
  if (!o) {
    return (
      <>
        <PageHeader title="Group" />
        <Section><Empty>This group&apos;s figures are not open to you. Ask the head office to give you access in its Group settings.</Empty></Section>
      </>
    );
  }

  const rows = o.campuses.filter((c) => c.school_id);
  const missing = o.campuses.filter((c) => !c.school_id && !c.head_office);
  const total = (b: Block, k: string) => rows.reduce((s, c) => s + (Number(c[b]?.[k]) || 0), 0);
  const beds = total("hostel", "beds");

  return (
    <>
      <PageHeader title="Group" sub={`${o.group.owner}: ${o.group.name}. Open a campus to work in it.`}>
        {ctx.trustGroups.length > 1 && ctx.trustGroups.map((g) => (
          <Link key={g.id} href={`/group?g=${g.id}`} className={g.id === group.id ? "text-[13px] font-medium text-cx-text" : `text-[13px] ${linkCls}`}>{g.name}</Link>
        ))}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="Campuses" value={rows.length} />
        <Kpi label="Visitors today" value={total("visitors", "today")} />
        <Kpi label="Gate movements today" value={total("gate", "in") + total("gate", "out")} />
        <Kpi label="Hostel occupancy" value={beds ? pct(total("hostel", "residents"), beds) : "n/a"} sub={beds ? `${total("hostel", "residents")} of ${beds} beds` : undefined} />
        <Kpi label="Purchase requests open" value={total("purchase", "pending") + total("purchase", "to_order")} />
        <Kpi label="Repairs late" value={total("repairs", "late")} />
      </div>

      <div className="mb-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {([["Beds taken", "hostel", "residents"], ["Visitors today", "visitors", "today"], ["Repairs open", "repairs", "open"]] as [string, Block, string][]).filter(([, b, k]) => total(b, k) > 0).map(([title, b, k]) => (
          <Card key={title} title={title}><Bars label={title} rows={rows.filter((c) => c[b]).map((c) => ({ label: c.label, v: Number(c[b]?.[k] ?? 0) }))} /></Card>
        ))}
      </div>

      <div className="space-y-8">
        {SECTIONS.map((s) => {
          const blocks = [...new Set(s.parts.map((p) => p.block))];
          const these = rows.filter((c) => blocks.some((b) => c[b]));
          if (!these.length) return null;
          const hostel = s.title === "Hostel";
          return (
            <Section key={s.title} title={s.title} desc={s.desc} flush>
              <Table head={[{ label: "Campus" }, ...s.parts.map((p) => ({ label: p.label, right: true })), ...(hostel ? [{ label: "Occupancy", right: true }] : [])]}>
                {these.map((c) => (
                  <tr key={c.member_org}>
                    <td className={td}>
                      {c.can_open && c.slug ? <a href={`/go?org=${encodeURIComponent(c.slug)}`} className={linkCls}>{c.label}</a> : <span className="text-cx-text">{c.label}</span>}
                      {c.school_id === ctx.school.id && <span className="ml-1.5 text-[12px] text-cx-muted">this campus</span>}
                    </td>
                    {s.parts.map((p) => {
                      const v = c[p.block]?.[p.key];
                      return <td key={p.block + p.key} className={`${td} ${num} ${p.bad && Number(v) > 0 ? "text-cx-bad" : ""}`}>{v ?? "n/a"}</td>;
                    })}
                    {hostel && <td className={`${td} ${num}`}>{pct(Number(c.hostel?.residents ?? 0), Number(c.hostel?.beds ?? 0))}</td>}
                  </tr>
                ))}
                {these.length > 1 && (
                  <tr className="font-medium">
                    <td className={`${td} text-cx-text`}>Total</td>
                    {s.parts.map((p) => <td key={p.block + p.key} className={`${td} ${num} text-cx-text`}>{total(p.block, p.key)}</td>)}
                    {hostel && <td className={`${td} ${num} text-cx-text`}>{pct(total("hostel", "residents"), beds)}</td>}
                  </tr>
                )}
              </Table>
            </Section>
          );
        })}

        {missing.length > 0 && (
          <p className="text-[13px] text-cx-muted">
            Not linked yet: {missing.map((c) => c.label).join(", ")}.
            {ctx.admin && <> <Link href="/settings/campuses" className={linkCls}>Link them in Campus links</Link></>}
          </p>
        )}
      </div>
    </>
  );
}
