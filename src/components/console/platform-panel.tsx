"use client";
import { usePathname } from "next/navigation";
import { PanelLink, NavGroup } from "./nav-link";

type Item = { href: string; name: string; status: string };
const dot = (s: string) => (s === "active" ? "ok" : "warn") as "ok" | "warn";

function Title({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 px-2 pt-1 text-[15px] font-semibold leading-5 text-cx-text">{children}</p>;
}

export function PlatformPanel({ perms, universities, schools, addresses = [] }: { perms: string[]; universities: Item[]; schools: Item[]; addresses?: { slug: string; name: string }[] }) {
  const p = usePathname();
  const all = [...universities, ...schools];
  const has = (...k: string[]) => k.some((x) => perms.includes(x));

  if (p.startsWith("/console/health")) {
    const hrefs = addresses.map((a) => `/console/health/${a.slug}`);
    return (
      <>
        <Title>Health</Title>
        <div className="space-y-0.5">
          <PanelLink href="/console/health" exact icon="pulse" label="Platform overview" />
          <NavGroup id="plat-health-addr" label="By address" icon="institution" hrefs={hrefs}>
            {addresses.map((a) => <PanelLink key={a.slug} sub href={`/console/health/${a.slug}`} label={a.name} />)}
          </NavGroup>
        </div>
      </>
    );
  }

  if (p.startsWith("/console/team")) {
    return (
      <>
        <Title>Team</Title>
        <div className="space-y-0.5">
          <PanelLink href="/console/team" exact icon="team" label="People" />
          <PanelLink href="/console/team/roles" icon="admins" label="Roles" />
          {has("activity") && <PanelLink href="/console/team/activity" icon="access" label="Activity log" />}
          <PanelLink href="/console/team/settings" icon="settings" label="Settings" />
        </div>
      </>
    );
  }

  if (p.startsWith("/console/institutions") || p.startsWith("/console/new") || p.startsWith("/console/features") || p.startsWith("/console/plans") || p.startsWith("/console/accounts") || p.startsWith("/console/links") || p.startsWith("/console/closures") || p.startsWith("/console/tickets")) {
    return (
      <>
        <Title>Institutions</Title>
        <div className="space-y-0.5">
          {has("inst.list") && <PanelLink href="/console/institutions" icon="institution" label="All institutions" meta={all.length ? String(all.length) : undefined} />}
          {has("inst.manage") && <PanelLink href="/console/new" icon="new" label="New institution" />}
          {has("features.view") && <PanelLink href="/console/features" icon="settings" label="Features" />}
          {has("billing.view") && <PanelLink href="/console/plans" icon="overview" label="Plans" />}
          {has("accounts") && <PanelLink href="/console/accounts" icon="institution" label="Accounts" />}
          {has("links.view") && <PanelLink href="/console/links" icon="pulse" label="Product links" />}
          {has("tickets.all", "tickets.assigned") && <PanelLink href="/console/tickets" icon="pulse" label="Tickets" />}
          {has("closures") && <PanelLink href="/console/closures" icon="institution" label="Closures" />}
          {universities.length > 0 && (
            <NavGroup id="plat-unis" label="Universities" icon="campuses" hrefs={universities.map((u) => u.href)}>
              {universities.map((u) => <PanelLink key={u.href} sub href={u.href} label={u.name} dot={dot(u.status)} />)}
            </NavGroup>
          )}
          {schools.length > 0 && (
            <NavGroup id="plat-schools" label="Schools" icon="students" hrefs={schools.map((s) => s.href)}>
              {schools.map((s) => <PanelLink key={s.href} sub href={s.href} label={s.name} dot={dot(s.status)} />)}
            </NavGroup>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <Title>Home</Title>
      <div className="space-y-0.5">
        <PanelLink href="/console" exact icon="overview" label="Dashboard" />
        {all.length > 0 && (
          <NavGroup id="plat-home-inst" label="Your institutions" icon="institution" hrefs={all.map((i) => i.href)}>
            {all.map((i) => <PanelLink key={i.href} sub href={i.href} label={i.name} dot={dot(i.status)} />)}
          </NavGroup>
        )}
      </div>
    </>
  );
}
