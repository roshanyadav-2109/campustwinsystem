import { TableTools } from "@/ui/table-tools";
import { RailLink } from "./nav-link";
import { Icon } from "./icons";
import { can, getConsoleUser } from "@/lib/support";

// The console frame below the black bar: icon rail (toolkits) + panel (the
// current toolkit's pages) + a fluid work area of cards.
// The rail shows only the toolkits this person may open (1001); each page checks again on the server.
async function Rail() {
  const u = await getConsoleUser();
  return (
    <>
      <RailLink href="/console" exact icon={<Icon name="home" size={20} />} label="Home" />
      {can(u, "owner.dash") && <RailLink href="/console/owner" icon={<Icon name="overview" size={20} />} label="Owner" />}
      {can(u, "inst.list", "billing.view", "accounts", "links.view", "tickets.all", "tickets.assigned", "closures") && (
        <RailLink href={can(u, "inst.list") ? "/console/institutions" : can(u, "billing.view") ? "/console/plans" : can(u, "accounts") ? "/console/accounts" : "/console/tickets"}
          icon={<Icon name="institution" size={20} />} label="Institutions"
          also={["/console/features", "/console/institutions", "/console/school", "/console/university", "/console/new", "/console/plans", "/console/accounts", "/console/links", "/console/tickets", "/console/closures"]} />
      )}
      {can(u, "sales.all", "sales.own") && <RailLink href="/console/sales" icon={<Icon name="briefcase" size={20} />} label="Sales" />}
      {can(u, "money.view", "golive") && <RailLink href="/console/billing" icon={<Icon name="fees" size={20} />} label="Billing" />}
      {can(u, "onboard.view") && <RailLink href="/console/onboarding" icon={<Icon name="check" size={20} />} label="Onboarding" />}
      {can(u, "cust.health") && <RailLink href="/console/customer-health" icon={<Icon name="alert" size={20} />} label="Customers" />}
      {can(u, "health") && <RailLink href="/console/health" icon={<Icon name="pulse" size={20} />} label="Health" />}
      {can(u, "team.view") && <RailLink href="/console/team" icon={<Icon name="team" size={20} />} label="Team" />}
    </>
  );
}

export function Shell({ panel, crumbs, children }: { panel: React.ReactNode; crumbs?: React.ReactNode; children: React.ReactNode; brand?: React.ReactNode; nav?: React.ReactNode }) {
  return (
    <div className="lg:grid lg:min-h-[calc(100dvh-3rem)] lg:grid-cols-[84px_248px_minmax(0,1fr)]">
      <aside className="sticky top-12 z-20 hidden h-[calc(100dvh-3rem)] flex-col items-center gap-1 border-r border-cx-line bg-cx-side py-3 lg:flex">
        <Rail />
      </aside>
      <aside className="sticky top-12 z-20 hidden h-[calc(100dvh-3rem)] overflow-y-auto border-r border-cx-line bg-cx-side px-2 pb-6 pt-3 lg:block">
        {panel}
      </aside>

      <nav className="sticky top-12 z-30 flex gap-1 overflow-x-auto border-b border-cx-line bg-cx-side px-2 py-1.5 lg:hidden">
        <Rail />
      </nav>

      <div className="min-w-0 bg-cx-bg">
        <main className="cx-main mx-auto w-full max-w-[1440px] px-6 pb-10 pt-3">
          {crumbs}
          <TableTools />
          {children}
        </main>
      </div>
    </div>
  );
}

export function PanelTitle({ title, sub }: { title: string; sub?: React.ReactNode }) {
  return (
    <div className="mb-3 border-b border-cx-line px-2 pb-3 pt-1">
      <p className="text-[15px] font-semibold leading-5 text-cx-text">{title}</p>
      {sub && <div className="mt-1 text-[12px] text-cx-muted">{sub}</div>}
    </div>
  );
}

export function NavLabel({ children }: { children: React.ReactNode }) {
  return <p className="px-3 pb-1 pt-5 text-[12.5px] text-cx-muted">{children}</p>;
}
