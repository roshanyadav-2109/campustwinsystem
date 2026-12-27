import Link from "next/link";
import { ProductSwitcher } from "@/components/product-switcher";
import type { OpsCtx } from "@/lib/context";
import { NavLink } from "@/components/nav-link";
import { Icon } from "@/components/icons";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { navFor } from "@/lib/nav";
import { Bell } from "@/components/bell";
import { switchCampus, switchInstitution } from "@/app/(app)/actions";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Black product bar with the institution's colour underneath, a grouped sidebar for this person's areas, the work area.
export function Shell({ ctx, children }: { ctx: OpsCtx; children: React.ReactNode }) {
  const groups = navFor(ctx);
  const side = (
    <>
      {groups.map((g) => (
        <div key={g.group} className="mb-3">
          {groups.length > 1 && <p className="mb-1 px-3 text-[12px] font-medium text-cx-muted">{g.group}</p>}
          <div className="space-y-0.5">
            {g.items.map((n) => <NavLink key={n.href} href={n.href} icon={n.icon} label={n.label} exact={n.exact} />)}
          </div>
        </div>
      ))}
    </>
  );
  const flat = groups.flatMap((g) => g.items);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b-[3px] bg-cx-bar px-4 text-white" style={{ borderBottomColor: ctx.school.colour }}>
        <Link href="/home" className="flex min-w-0 items-center gap-2.5">
          {ctx.school.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ctx.school.logoUrl} alt="" className="h-7 w-auto max-w-[120px] rounded-[3px] bg-white object-contain p-0.5" />
          )}
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{ctx.school.shortName || ctx.school.name}</span>
        </Link>
        <span className="hidden truncate text-[13px] text-white/60 sm:inline">Operations</span>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {ctx.universityAdmin && ctx.campuses.length > 1 ? (
            <ActionForm action={switchCampus} className="flex items-center gap-2">
              <label htmlFor="campus" className="sr-only">Campus</label>
              <select id="campus" name="campus" defaultValue={String(ctx.school.id)} className="max-w-[220px] truncate rounded-md border border-white/20 bg-white/10 px-2 py-1 text-[13px] text-white">
                {ctx.campuses.map((o) => <option key={o.id} value={o.id} className="text-cx-text">{o.name}</option>)}
              </select>
              <button className="rounded-md border border-white/20 px-2 py-1 text-[12.5px] text-white/85 hover:bg-white/10">Open</button>
            </ActionForm>
          ) : !ctx.universityAdmin && ctx.institutions.length > 1 ? (
            <ActionForm action={switchInstitution} className="flex items-center gap-2">
              <label htmlFor="org" className="sr-only">Institution</label>
              <select id="org" name="org" defaultValue={ctx.school.slug} className="max-w-[220px] truncate rounded-md border border-white/20 bg-white/10 px-2 py-1 text-[13px] text-white">
                {ctx.institutions.map((o) => <option key={o.slug} value={o.slug} className="text-cx-text">{o.name}</option>)}
              </select>
              <button className="rounded-md border border-white/20 px-2 py-1 text-[12.5px] text-white/85 hover:bg-white/10">Open</button>
            </ActionForm>
          ) : null}
          <Bell ctx={ctx} />
          <ProductSwitcher current="ops" currentOrg={ctx.school.slug} />
          <details className="relative min-w-0">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1 text-[13px] text-white/85 hover:bg-white/10">
              {/* short on a phone, so the bar never pushes the page wider than the screen */}
              <span className="max-w-[88px] truncate sm:max-w-[180px]">{ctx.staff.name || ctx.email || "Account"}</span>
              <Icon name="chevron-down" size={14} />
            </summary>
            <div className="absolute right-0 mt-1 w-56 overflow-hidden rounded-md border border-cx-line bg-cx-card py-1 text-cx-text shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
              <a href={`https://${ctx.school.slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/dashboard`} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">Open CampusTwin</a>
              <Link href="/devices" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">My devices</Link>
              <form action="/auth/signout" method="post">
                <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">
                  <Icon name="sign-out" size={16} /> Sign out
                </button>
              </form>
            </div>
          </details>
        </div>
      </header>

      <div className="lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
        <div className="hidden border-r border-cx-line bg-cx-side lg:block">
          <aside className="sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto px-2 pb-6 pt-3">
            <p className="mb-2 truncate px-3 text-[13px] font-semibold text-cx-text" title={ctx.school.name}>{ctx.school.name}</p>
            <nav>{side}</nav>
          </aside>
        </div>
        <nav className="sticky top-12 z-20 flex gap-1 overflow-x-auto border-b border-cx-line bg-cx-side px-2 py-1.5 lg:hidden">
          {flat.map((n) => <NavLink key={n.href} href={n.href} icon={n.icon} label={n.label} exact={n.exact} />)}
        </nav>
        <div className="flex min-w-0 flex-col">
          {ctx.readOnly && (
            <div role="status" className="border-b border-cx-line bg-cx-card px-4 py-2 text-[13px] text-cx-text-2 sm:px-6">
              You can look at everything here; changes are made by the office and the people in charge of each area.
            </div>
          )}
          <main className="mx-auto w-full max-w-[1280px] min-w-0 flex-1 px-4 pb-12 pt-5 sm:px-6">{children}</main>
          <footer className="px-4 pb-5 text-center text-[12px] text-cx-faint sm:px-6">Eternity Operations</footer>
        </div>
      </div>
      <Toaster /><TableTools />
    </div>
  );
}
