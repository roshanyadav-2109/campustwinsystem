import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { NavLink } from "@/components/nav-link";
import { Icon } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { NAV, GROUP_ORDER } from "@/lib/nav";
import { MobileNav } from "@/components/mobile-nav";

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="lg:pt-4">
      <p className="hidden px-3 pb-1 text-[12px] text-cx-muted lg:block">{label}</p>
      <div className="flex gap-1 lg:block lg:space-y-0.5">{children}</div>
    </div>
  );
}

import { ROLE_NAME } from "@/lib/roles";
function roleLabel(ctx: Ctx) {
  const names = ["owner", "office_admin", "finance", "chapter_admin", "batch_admin", "moderator", "viewer"].filter((r) => ctx.roles.includes(r)).map((r) => ROLE_NAME[r]);
  if (ctx.it) names.push("IT coordinator");
  if (names.length) return names.join(", ");
  return ctx.role === "admin" ? "Office admin" : ctx.role === "editor" ? "Alumni office" : ctx.memberStatus === "pending" ? "Alumnus (waiting for verification)" : "Alumnus";
}

// Black product bar, this product's own short sidebar, and the work area.
export function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const visible = NAV.filter((e) => e.show(ctx));
  const nav = (
    <>
      <div className="flex gap-1 lg:block"><NavLink href={ctx.itOnly ? "/it" : "/home"} icon="home" label="Home" exact /></div>
      {GROUP_ORDER.map((g) => {
        const items = visible.filter((e) => e.group === g);
        if (!items.length) return null;
        return (
          <Group key={g} label={g}>
            {items.map((e) => <NavLink key={e.href} href={e.href} icon={e.icon} label={e.label} exact={e.exact} />)}
          </Group>
        );
      })}
    </>
  );

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-12 items-center gap-3 bg-cx-bar px-4 text-white">
        <Link href="/home" className="flex items-baseline gap-2">
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Eternity</span>
          <span className="text-[15px] text-white/70">Alumni</span>
        </Link>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {ctx.orgs.length > 1 ? (
            <ActionForm action={switchOrg} className="flex items-center gap-2">
              <label htmlFor="org" className="sr-only">Organisation</label>
              <select id="org" name="org" defaultValue={ctx.org.id} className="max-w-[120px] truncate rounded-md border border-white/20 sm:max-w-[220px] bg-white/10 px-2 py-1 text-[13px] text-white">
                {ctx.orgs.map((o) => <option key={o.id} value={o.id} className="text-cx-text">{o.name}</option>)}
              </select>
              <button className="rounded-md border border-white/20 px-2 py-1 text-[12.5px] text-white/85 hover:bg-white/10">Open</button>
            </ActionForm>
          ) : (
            <span className="hidden truncate text-[13px] text-white/80 sm:inline">{ctx.org.name}</span>
          )}
          {/* Twin AI and Twin Agent in the top bar (demo builds, server-checked) */}
          <Suspense fallback={null}><TwinDemoGate ctx={{ product: "alumni", role: String(ctx.role) }} variant="top" /></Suspense>
          <ProductSwitcher current="alumni" currentOrg={ctx.org.id} />
          <details className="relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1 text-[13px] text-white/85 hover:bg-white/10">
              <span className="hidden max-w-[180px] truncate sm:inline">{ctx.email ?? "Account"}</span><span className="sm:hidden">Account</span>
              <Icon name="chevron-down" size={14} />
            </summary>
            <div className="absolute right-0 mt-1 w-52 overflow-hidden rounded-md border border-cx-line bg-cx-card py-1 text-cx-text shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
              <p className="px-3 py-2 text-[12px] text-cx-muted">Your role: {roleLabel(ctx)}</p>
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
            <p className="mb-1 truncate px-3 text-[13px] font-semibold text-cx-text" title={ctx.org.name}>{ctx.org.name}</p>
            <nav>{nav}</nav>
          </aside>
        </div>
        <MobileNav groups={GROUP_ORDER} items={[{ href: ctx.itOnly ? "/it" : "/home", icon: "home", label: "Home", group: "", exact: true }, ...visible.map(({ href, icon, label, group, exact }) => ({ href, icon, label, group, exact }))]} />
        <main className="mx-auto w-full max-w-[1280px] min-w-0 px-4 pb-12 pt-5 sm:px-6">
          {ctx.readOnly && (
            <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
              <b className="font-semibold text-cx-text">This alumni office is read-only.</b> The trial or plan has ended. Everything can be read and nothing has been deleted.{" "}
              {(ctx.isOwner || ctx.isOfficeAdmin) ? <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">See billing</Link> : "Ask the account owner to pay the open invoice."}
            </p>
          )}
          {!ctx.readOnly && ctx.billing.status === "trial" && ctx.billing.trialDaysLeft !== null && ctx.billing.trialDaysLeft <= 5 && (ctx.isOwner || ctx.isOfficeAdmin) && (
            <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
              Your free trial ends in {ctx.billing.trialDaysLeft} {ctx.billing.trialDaysLeft === 1 ? "day" : "days"}. <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">Choose a plan</Link>
            </p>
          )}
          {children}
        </main>
      </div>
      <Toaster /><TableTools />
    </div>
  );
}
