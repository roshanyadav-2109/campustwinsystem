import { redirect } from "next/navigation";
import Link from "next/link";
import { getOpsCtx, KIND_LABEL, seesArea } from "@/lib/context";
import { menuFor, pagesOf } from "@/lib/nav";
import { PageHeader, Empty, btnGhost, btnPrimary } from "@/components/ui";
import { Bars, Card } from "@/components/charts";
import { AssetsCard, DeskCard, GateCard, HostelCard, LibraryCard, MessCard, RepairsCard, StoresCard, TransportCard } from "@/components/home-cards";
import { seesDesk, seesGate } from "@/lib/frontdesk/scope";
import { loose } from "@/lib/loose";

export const metadata = { title: "Home" };

// The day's main jobs, one click away when the person's menu has the page: [page, words]
const DAILY: [string, string][] = [
  ["/gate", "Scan at the gate"], ["/front-desk", "Sign a visitor in"], ["/hostel/roll", "Take roll call"],
  ["/hostel/desk", "Hostel desk"], ["/mess/meals", "Serve a meal"],
  ["/library/desk", "Lend or take back a book"], ["/transport/conductor", "Run a bus trip"],
  ["/inventory/moves", "Stock in or out"], ["/maintenance", "Log a repair"], ["/maintenance/work", "My work orders"],
];
// What is waiting (0761 ops_my_today, one read): [count key, page it opens, words, is it late]; only counts above 0 are shown
const TODAY: [string, string, string, boolean?][] = [
  ["hostel_late", "/hostel/passes?v=late", "Residents late back", true], ["hostel_passes", "/hostel/passes", "Hostel passes to approve"],
  ["gate_passes", "/front-desk/passes", "Pick-up passes to approve"], ["visitors_inside", "/front-desk", "Visitors not signed out"],
  ["maintenance_new", "/maintenance?show=new", "Repairs to assign"], ["my_work", "/maintenance/work?show=mine", "Work orders for you"],
  ["sick_meals", "/mess/sick", "Sick meals asked"], ["purchase_requests", "/inventory/requests", "Purchase requests to approve"],
];
const UNIT_ROLE: Record<string, string> = { head: "In charge", staff: "Staff", viewer: "View only" };

// Home: what needs doing now, the day's jobs, then one graph for each area this person works in.
export default async function Home() {
  const ctx = await getOpsCtx();
  if (ctx.itOnly) redirect("/it");   // the IT coordinator alone lands on the IT home (0975)
  const open = new Set(pagesOf(menuFor(ctx)).map((p) => p.href));
  const daily = ctx.readOnly ? [] : DAILY.filter(([href]) => open.has(href)).slice(0, 6);
  const { data: counts } = ctx.readOnly ? { data: null } : await loose(ctx.db).rpc("ops_my_today");
  const c = (counts ?? {}) as Record<string, number>;
  // only work whose page this person can open; early pick-up is a school page
  const needs = TODAY.filter(([k, href]) => Number(c[k]) > 0 && (!/^\/(hostel|front-desk)/.test(href) || open.has(`/${href.split("/")[1].split("?")[0]}`)) && (k !== "gate_passes" || !ctx.school.higherEd))
    .map(([k, href, label, late]) => ({ label, href, late, v: Number(c[k]), text: Number(c[k]) >= 100 ? "100+" : String(c[k]) }));
  const units = ctx.units.filter((u) => u.active && !ctx.readAreas.includes(u.area));
  const cards = [
    seesArea(ctx, "hostel") && <HostelCard key="hostel" ctx={ctx} />,
    seesArea(ctx, "mess") && <MessCard key="mess" ctx={ctx} />,
    seesArea(ctx, "transport") && <TransportCard key="transport" ctx={ctx} />,
    seesDesk(ctx) && <DeskCard key="desk" ctx={ctx} />,
    seesGate(ctx) && <GateCard key="gate" ctx={ctx} />,
    seesArea(ctx, "library") && <LibraryCard key="library" ctx={ctx} />,
    seesArea(ctx, "facilities") && <RepairsCard key="repairs" ctx={ctx} />,
    seesArea(ctx, "inventory") && <StoresCard key="stores" ctx={ctx} />,
    seesArea(ctx, "assets") && !seesArea(ctx, "facilities") && <AssetsCard key="assets" ctx={ctx} />,
  ].filter(Boolean);
  return (
    <>
      <PageHeader show title={`Hello, ${ctx.staff.name.split(" ")[0] || "there"}`} />
      {daily.length > 0 && (
        <nav aria-label="Your daily work" className="mb-4 flex flex-wrap gap-2">
          {daily.map(([href, label], i) => <Link key={href} href={href} className={i ? btnGhost : btnPrimary}>{label}</Link>)}
        </nav>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {!ctx.readOnly && (cards.length > 0 || needs.length > 0) && (
          <Card title="Needs you today">
            {needs.length ? <Bars label="Needs you today" rows={needs} /> : <p className="text-[14px] text-cx-text-2">Nothing is waiting for you.</p>}
          </Card>
        )}
        {cards}
        {units.length > 0 && (
          <Card title="Where you work">
            <ul className="space-y-2.5 text-[13px]">
              {units.map((u) => (
                <li key={u.id}><span className="block text-cx-text">{u.name}</span><span className="text-cx-muted">{KIND_LABEL[u.kind]}, {UNIT_ROLE[u.myRole].toLowerCase()}</span></li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      {!cards.length && !units.length && <Empty>{open.has("/transport/conductor") ? <Link href="/transport/conductor" className={btnPrimary}>Open the crew console</Link> : "No area yet. Ask the office to add you under Units."}</Empty>}
    </>
  );
}
