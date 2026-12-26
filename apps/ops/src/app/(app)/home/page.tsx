import { redirect } from "next/navigation";
import Link from "next/link";
import { getOpsCtx, AREAS, AREA_LABEL, KIND_LABEL, seesArea, unitsIn } from "@/lib/context";
import { navFor } from "@/lib/nav";
import { PageHeader, Section, Empty } from "@/components/ui";
import { loose } from "@/lib/loose";

export const metadata = { title: "Home" };

const ROLE_LABEL: Record<string, string> = {
  ops_head: "Operations Head", hostel_head: "Chief Warden", mess_head: "Mess Manager", transport_head: "Transport head",
  library_head: "Head Librarian", librarian: "Librarian", front_desk_head: "Front desk head", facilities_head: "Facilities Manager",
  inventory_head: "Stores Officer", warden: "Warden", front_desk: "Front Desk Officer", office: "Office", principal: "Principal",
  management: "Management (view only)", erp: "IT Coordinator", crew: "Bus crew", unit_staff: "Unit staff",
};
// The day's main tasks, shown first when the person's menu has them: [menu page that must be open to them, page, label]
const DAILY: [string, string, string][] = [
  ["/gate", "/gate", "Scan at the gate"], ["/front-desk", "/front-desk", "Sign a visitor in"], ["/hostel", "/hostel/roll", "Roll call"],
  ["/hostel", "/hostel/desk", "Hostel desk"], ["/hostel", "/hostel/passes", "Hostel passes"], ["/mess", "/mess/meals", "Meal counter"],
  ["/library/desk", "/library/desk", "Lend and take back"], ["/transport/conductor", "/transport/conductor", "Crew console"],
  ["/transport/live", "/transport/live", "Live buses"], ["/inventory/moves", "/inventory/moves", "Stock in and out"],
  ["/maintenance", "/maintenance", "Maintenance requests"], ["/maintenance/work", "/maintenance/work", "Work orders"],
];
// "Needs you today" (0761, one read): [count key, page it opens, words]; only counts above 0 are shown
const TODAY: [string, string, string][] = [
  ["hostel_passes", "/hostel/passes", "passes to approve"], ["hostel_late", "/hostel/passes?v=late", "residents late back"],
  ["gate_passes", "/front-desk/passes", "pick-up passes to approve"], ["visitors_inside", "/front-desk", "visitors not signed out"],
  ["maintenance_new", "/maintenance?show=new", "problems to assign"], ["my_work", "/maintenance/work?show=mine", "work orders for you"],
  ["sick_meals", "/mess/sick", "sick meals asked"], ["purchase_requests", "/inventory/requests", "purchase requests to approve"],
];
// The role line names what the person is in Operations: the Operations posts (head, warden, librarian...), not the campus titles
// that came with them (Principal, Office) or the plain unit membership. Only when they have nothing more specific are those shown.
const GENERIC = new Set(["principal", "office", "management", "unit_staff", "erp"]);
function opsRoleLine(roles: string[]): string {
  const specific = roles.filter((r) => !GENERIC.has(r));
  const pick = specific.length ? specific : roles.slice(0, 1);
  return pick.map((r) => ROLE_LABEL[r] ?? r).join(" · ");
}
const UNIT_ROLE: Record<string, string> = { head: "In charge", staff: "Staff", viewer: "View only" };

// Who I am here, which areas and units I work in, and the pages open to me.
export default async function Home() {
  const ctx = await getOpsCtx();
  if (ctx.itOnly) redirect("/it");   // the IT coordinator alone lands on the IT home (0975)
  const areas = AREAS.filter((a) => seesArea(ctx, a));
  const links = navFor(ctx).flatMap((g) => g.items).filter((n) => n.href !== "/home");
  const open = new Set(links.map((n) => n.href));
  const daily = ctx.readOnly ? [] : DAILY.filter(([need]) => open.has(need));
  const { data: counts } = ctx.readOnly ? { data: null } : await loose(ctx.db).rpc("ops_my_today");
  const c = (counts ?? {}) as Record<string, number>;
  // only work whose page this person can open: the area's page must be in their menu; early pick-up is a school page
  const needs = TODAY.filter(([k, href]) => Number(c[k]) > 0 && (!/^\/(hostel|front-desk)/.test(href) || open.has(`/${href.split("/")[1]}`)) && (k !== "gate_passes" || !ctx.school.higherEd));
  return (
    <>
      <PageHeader title={`Hello, ${ctx.staff.name.split(" ")[0] || "there"}`} sub={opsRoleLine(ctx.roles)} />
      {needs.length > 0 && (
        <div className="mb-4">
          <Section title="Needs you today" flush>
            <ul className="divide-y divide-cx-line">
              {needs.map(([k, href, words]) => (
                <li key={k}><Link href={href} className="flex items-center gap-3 px-5 py-3 text-[14px] text-cx-text hover:bg-cx-raised">
                  <span className="w-10 text-right text-[16px] font-semibold tabular-nums">{Number(c[k]) >= 100 ? "100+" : c[k]}</span><span>{words}</span></Link></li>
              ))}
            </ul>
          </Section>
        </div>
      )}
      {daily.length > 0 && (
        <nav aria-label="Your daily work" className="mb-4 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(170px,1fr))]">
          {daily.map(([, href, label]) => (
            <Link key={href} href={href} className="rounded-[10px] border border-cx-line bg-cx-card px-4 py-3 text-[14px] font-medium text-cx-text hover:bg-cx-raised">{label}</Link>
          ))}
        </nav>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="My areas" flush>
          {areas.length ? (
            <ul className="divide-y divide-cx-line">
              {areas.map((a) => {
                const units = unitsIn(ctx, a);
                const whole = ctx.readAreas.includes(a);
                return (
                  <li key={a} className="px-5 py-3">
                    <p className="text-[14px] font-medium text-cx-text">{AREA_LABEL[a]}</p>
                    <p className="text-[12.5px] text-cx-muted">
                      {whole ? (ctx.writeAreas.includes(a) ? "Head of the whole area" : "Every unit, view only") : "Your units"}
                      {units.length ? `: ${units.slice(0, 6).map((u) => `${u.name}${whole ? "" : ` (${UNIT_ROLE[u.myRole]})`}`).join(", ")}${units.length > 6 ? ` and ${units.length - 6} more` : ""}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>No area yet. Ask the office to add you under Units.</Empty>}
        </Section>
        <div className="lg:hidden"><Section title="Open" flush>
          {links.length ? (
            <ul className="divide-y divide-cx-line">
              {links.map((n) => (
                <li key={n.href}><Link href={n.href} className="block px-5 py-2.5 text-[13.5px] text-cx-text hover:bg-cx-raised">{n.label}</Link></li>
              ))}
            </ul>
          ) : <Empty>Nothing here yet.</Empty>}
        </Section></div>
      </div>
      {ctx.units.some((u) => !ctx.readAreas.includes(u.area)) && (
        <div className="mt-4">
          <Section title="My units" flush>
            <ul className="divide-y divide-cx-line">
              {ctx.units.filter((u) => u.active && !ctx.readAreas.includes(u.area)).map((u) => (
                <li key={u.id} className="flex items-center justify-between px-5 py-2.5 text-[13.5px]">
                  <span className="text-cx-text">{u.name} <span className="text-cx-muted">· {KIND_LABEL[u.kind]}</span></span>
                  <span className="text-cx-text-2">{UNIT_ROLE[u.myRole]}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}
    </>
  );
}
