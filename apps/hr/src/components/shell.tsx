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

// The sidebar, the top bar and the work area.
export function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const nav = (
    <>
      {NAV.filter((n) => n.show(ctx)).map((n) => n.href === "/chat" ? <ChatNavLink key={n.href} href={n.href} icon={n.icon} label={n.label} /> : <NavLink key={n.href} href={n.href} icon={n.icon} label={n.label} exact={n.exact} />)}
    </>
  );

  // One white sidebar and a white top bar, as Cashfree's dashboard: no black bar, no second menu (owner, 25 Dec 2026).
  return (
    <div className="min-h-dvh bg-white">
      <div className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-white lg:flex">
        <Link href={ctx.itOnly ? "/it" : "/home"} className="flex h-16 shrink-0 items-center gap-2.5 px-5">
          {ctx.brand.hasLogo && ctx.brand.sub ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/brand/logo/${ctx.brand.sub}?v=${ctx.brand.logoVersion}`} alt="" className="h-8 w-8 rounded-[9px] object-contain" />
          ) : <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[#14161a] text-[13px] font-bold text-[#7fa8ff]" aria-hidden>HR</span>}
          <span className="min-w-0 leading-tight"><span className="block text-[15px] font-semibold tracking-[-0.01em]">Eternity HR</span><span className="block max-w-[160px] truncate text-[12px] text-cx-muted" title={ctx.brand.name}>{ctx.brand.name}</span></span>
          {PREVIEW && <span className="rounded border border-cx-line px-1.5 text-[11px] text-cx-muted">Preview</span>}
        </Link>
        <aside className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-3 pb-6 pt-2">
          <nav className="space-y-0.5">{nav}</nav>
          {/* investor demo only (server-checked): Twin AI and Twin Agent */}
          <Suspense fallback={null}><TwinDemoGate ctx={{ product: "hr", role: ctx.isAdmin || ctx.isHrHead ? "admin" : ctx.isOwner ? "owner" : "employee", who: ctx.email ?? "HR", place: ctx.brand.name }} /></Suspense>
        </aside>
      </div>

      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-[#e8eaee] bg-white px-4 sm:px-6">
          <Link href={ctx.itOnly ? "/it" : "/home"} className="truncate text-[15px] font-semibold lg:hidden">Eternity HR</Link>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {ctx.orgs.length > 1 && (
              <ActionForm action={switchOrg} className="flex items-center gap-2">
                <label htmlFor="org" className="sr-only">Organisation</label>
                <select id="org" name="org" defaultValue={ctx.org.id} className="h-9 max-w-[220px] truncate rounded-[9px] border border-cx-line bg-white px-2 text-[13px]">
                  {ctx.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <button className="h-9 rounded-[9px] border border-cx-line px-3 text-[13px] hover:bg-cx-raised">Open</button>
              </ActionForm>
            )}
            <Bell ctx={ctx} />
            <HelpLink />
            <ProductSwitcher current="hr" currentOrg={ctx.org.id} />
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[10px] py-1 pl-1 pr-2 hover:bg-cx-raised" title={ctx.email ?? "Account"}>
                <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[#e8f0ff] text-[13px] font-semibold text-[#1f56d6]" aria-hidden>{(ctx.email ?? "A")[0].toUpperCase()}</span>
                <span className="hidden max-w-[160px] truncate text-[13px] sm:inline">{ctx.email ?? "Account"}</span>
                <span className="sr-only sm:hidden">Account</span>
                <Icon name="chevron-down" size={14} />
              </summary>
              <div className="absolute right-0 z-40 mt-1 w-56 overflow-hidden rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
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
        <MobileNav entries={NAV.filter((n) => n.show(ctx)).map(({ href, icon, label, exact }) => ({ href, icon, label, exact }))} />
        <Banner ctx={ctx} />
        <main className="w-full min-w-0 flex-1 px-4 pb-12 pt-6 sm:px-8">{children}</main>
        <footer className="px-4 pb-20 text-center text-[12px] text-cx-faint sm:px-6 lg:pb-5">Powered by Eternity</footer>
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
