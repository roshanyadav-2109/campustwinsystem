import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { NavLink } from "@/components/nav-link";
import { MobileNav } from "@/components/mobile-nav";
import { Icon } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { NAV } from "@/lib/nav";
import { Bell } from "@/components/bell";
import { ChatNavLink } from "@/components/chat-nav";
import { HelpLink } from "@/components/help-link";

const PREVIEW = process.env.NEXT_PUBLIC_HR_PREVIEW === "1";

// Black product bar, a short sidebar for this product only, and the work area.
export function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const nav = (
    <>
      {NAV.filter((n) => n.show(ctx)).map((n) => n.href === "/chat" ? <ChatNavLink key={n.href} href={n.href} icon={n.icon} label={n.label} /> : <NavLink key={n.href} href={n.href} icon={n.icon} label={n.label} exact={n.exact} />)}
    </>
  );

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b-[3px] bg-cx-bar px-4 text-white" style={{ borderBottomColor: ctx.brand.colour }}>
        <Link href={ctx.itOnly ? "/it" : "/home"} className="flex min-w-0 items-center gap-2.5">
          {ctx.brand.hasLogo && ctx.brand.sub && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/brand/logo/${ctx.brand.sub}?v=${ctx.brand.logoVersion}`} alt="" className="h-7 w-auto max-w-[120px] rounded-[3px] bg-white object-contain p-0.5" />
          )}
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{ctx.brand.name}</span>
        </Link>
        {PREVIEW && <span className="rounded border border-white/25 px-1.5 text-[11.5px] text-white/70">Preview</span>}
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
            <span className="hidden truncate text-[13px] text-white/60 sm:inline">Eternity HR</span>
          )}
          <Bell ctx={ctx} />
          <HelpLink />
          <ProductSwitcher current="hr" currentOrg={ctx.org.id} />
          <details className="relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1 text-[13px] text-white/85 hover:bg-white/10">
              {/* On a phone the email would push the page sideways: an icon stands in, and the menu shows the email. */}
              <span className="sm:hidden"><Icon name="staff" size={16} /><span className="sr-only">Account</span></span>
              <span className="hidden max-w-[180px] truncate sm:inline">{ctx.email ?? "Account"}</span>
              <Icon name="chevron-down" size={14} />
            </summary>
            <div className="absolute right-0 mt-1 w-48 overflow-hidden rounded-md border border-cx-line bg-cx-card py-1 text-cx-text shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
              <p className="truncate border-b border-cx-line px-3 pb-2 pt-1 text-[12.5px] text-cx-muted sm:hidden">{ctx.email ?? "Account"}</p>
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
        {/* The column carries the grey to the bottom of long pages; the menu inside stays in view. */}
        <div className="hidden border-r border-cx-line bg-cx-side lg:block">
          <aside className="sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto px-2 pb-6 pt-3">
            <p className="mb-2 truncate px-3 text-[13px] font-semibold text-cx-text" title={ctx.brand.name}>{ctx.brand.name}</p>
            <nav className="space-y-0.5">{nav}</nav>
            {/* investor demo only (server-checked): Twin AI and Twin Agent */}
            <Suspense fallback={null}><TwinDemoGate ctx={{ product: "hr", role: ctx.isAdmin || ctx.isHrHead ? "admin" : ctx.isOwner ? "owner" : "employee", who: ctx.email ?? "HR", place: ctx.brand.name }} /></Suspense>
          </aside>
        </div>
        <MobileNav entries={NAV.filter((n) => n.show(ctx)).map(({ href, icon, label, exact }) => ({ href, icon, label, exact }))} />
        <div className="flex min-w-0 flex-col">
          <Banner ctx={ctx} />
          <main className="mx-auto w-full max-w-[1280px] min-w-0 flex-1 px-4 pb-12 pt-5 sm:px-6">{children}</main>
          <footer className="px-4 pb-20 text-center text-[12px] text-cx-faint sm:px-6 lg:pb-5">Powered by Eternity</footer>
        </div>
      </div>
      <Toaster />
    </div>
  );
}

// Trial and read-only notices, for everyone; billing links only for those who can act on them.
function Banner({ ctx }: { ctx: Ctx }) {
  const b = ctx.billing;
  const canBill = ctx.isOwner || ctx.isAdmin;
  if (ctx.readOnly) {
    return (
      <div role="status" className="border-b border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2 sm:px-6">
        <b className="font-semibold text-cx-text">{b.status === "paused" ? "This account is suspended." : "The trial or plan has ended, so everything is read-only."}</b>{" "}
        Nothing has been deleted.{" "}
        {canBill ? <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">See billing</Link> : "Ask the account owner to pay the open invoice."}
      </div>
    );
  }
  if (b.status === "trial" && b.trialDaysLeft !== null && b.trialDaysLeft <= 14) {
    return (
      <div role="status" className="border-b border-cx-line bg-cx-card px-4 py-2 text-[13px] text-cx-text-2 sm:px-6">
        Free trial: <b className="font-semibold text-cx-text">{b.trialDaysLeft} {b.trialDaysLeft === 1 ? "day" : "days"} left</b>.{" "}
        {canBill && <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">Choose a plan</Link>}
      </div>
    );
  }
  return null;
}
