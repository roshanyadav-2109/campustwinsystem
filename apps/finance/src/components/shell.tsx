import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { NavLink } from "@/components/nav-link";
import { Icon } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { NAV, GROUP_ORDER } from "@/lib/nav";
import { SelectSearch } from "@/components/select-search";
import { GatewayAlertBanner } from "@/components/gateway-alerts";

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="lg:pt-4">
      <p className="hidden px-3 pb-1 text-[12px] text-cx-muted lg:block">{label}</p>
      <div className="flex gap-1 lg:block lg:space-y-0.5">{children}</div>
    </div>
  );
}

const ROLE_NAME: Record<string, string> = { owner: "Account owner", finance_head: "Finance Head", accountant: "Accountant", cashier: "Cashier", approver: "Approver", auditor: "Auditor", viewer: "Viewer" };
function roleLabel(ctx: Ctx) {
  const names = ["owner", "finance_head", "accountant", "cashier", "approver", "auditor", "viewer"].filter((r) => ctx.roles.includes(r) && !(r === "viewer" && ctx.roles.length > 1)).map((r) => ROLE_NAME[r]);
  if (ctx.itOnly) return "IT coordinator";
  return names.length ? names.join(", ") + (ctx.it ? ", IT coordinator" : "") : ctx.role === "admin" ? "Finance admin" : ctx.role === "accountant" ? "Accountant" : "Viewer";
}

// Black product bar, this product's own short sidebar, and the work area.
export function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const visible = NAV.filter((e) => e.show(ctx));
  const nav = (
    <>
      {!ctx.itOnly && <div className="flex gap-1 lg:block"><NavLink href="/home" icon="home" label="Home" exact /></div>}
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
        <Link href={ctx.itOnly ? "/it" : "/home"} className="flex items-baseline gap-2">
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Eternity</span>
          <span className="hidden text-[15px] text-white/70 sm:inline">Finance</span>
        </Link>
        {ctx.itOnly ? <div className="flex-1" /> : <form action="/search" role="search" className="ml-2 min-w-0 flex-1 sm:max-w-[320px]">
          <label htmlFor="top-search" className="sr-only">Search by number, party or payer</label>
          <input id="top-search" name="q" type="search" placeholder="Search number, party or payer" maxLength={60}
            className="h-8 w-full rounded-md border border-white/20 bg-white/10 px-2.5 text-[13px] text-white outline-none placeholder:text-white/55 focus:border-white/60" />
        </form>}
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {ctx.orgs.length > 1 ? (
            <ActionForm action={switchOrg} className="flex items-center gap-2">
              <label htmlFor="org" className="sr-only">Organisation</label>
              <select id="org" name="org" defaultValue={ctx.org.id} className="max-w-[220px] truncate rounded-md border border-white/20 bg-white/10 px-2 py-1 text-[13px] text-white">
                {ctx.orgs.map((o) => <option key={o.id} value={o.id} className="text-cx-text">{o.name}</option>)}
              </select>
              <button className="rounded-md border border-white/20 px-2 py-1 text-[12.5px] text-white/85 hover:bg-white/10">Open</button>
            </ActionForm>
          ) : (
            <span className="hidden truncate text-[13px] text-white/80 md:inline">{ctx.org.name}</span>
          )}
          <ProductSwitcher current="finance" currentOrg={ctx.org.id} />
          <details className="relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1 text-[13px] text-white/85 hover:bg-white/10">
              <span className="hidden max-w-[180px] truncate sm:inline">{ctx.email ?? "Account"}</span><span className="sm:hidden" aria-hidden>Account</span>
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
            {/* investor demo only (server-checked): Twin AI and Twin Agent */}
            <Suspense fallback={null}><TwinDemoGate ctx={{ product: "finance", role: ctx.role, who: ctx.email ?? "Finance", place: ctx.org.name }} /></Suspense>
          </aside>
        </div>
        <nav className="sticky top-12 z-20 flex gap-1 overflow-x-auto border-b border-cx-line bg-cx-side px-2 py-1.5 lg:hidden">{nav}</nav>
        <main className="mx-auto w-full max-w-[1280px] min-w-0 px-4 pb-12 pt-5 sm:px-6">
          {ctx.readOnly && (
            <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
              <b className="font-semibold text-cx-text">These books are read-only.</b> The trial or plan has ended. Everything can be read and nothing has been deleted.{" "}
              {(ctx.isOwner || ctx.isHead) ? <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">See billing</Link> : "Ask the account owner to pay the open invoice."}
            </p>
          )}
          {!ctx.readOnly && ctx.billing.status === "trial" && ctx.billing.trialDaysLeft !== null && ctx.billing.trialDaysLeft <= 5 && (ctx.isOwner || ctx.isHead) && (
            <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
              Your free trial ends in {ctx.billing.trialDaysLeft} {ctx.billing.trialDaysLeft === 1 ? "day" : "days"}. <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">Choose a plan</Link>
            </p>
          )}
          {(ctx.isOwner || ctx.isHead) && <GatewayAlertBanner db={ctx.db} orgId={ctx.org.id} />}
          {children}
        </main>
      </div>
      <Toaster />
      <SelectSearch />
    </div>
  );
}
