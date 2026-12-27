import Link from "next/link";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { SideNav, MobileNav, type MenuItem } from "@/components/nav-link";
import { DeskMark } from "@/components/desk-mark";
import { Icon } from "@/components/icons";
import { Bell, BellLink } from "@/components/bell";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { NAV } from "@/lib/nav";
import { ROLE_NAME } from "@/lib/roles";

function roleText(ctx: Ctx) {
  const names = ["owner", "desk_admin", "team_lead", "agent", "committee_member", "ombudsperson", "viewer"].filter((r) => ctx.roles.includes(r)).map((r) => ROLE_NAME[r]);
  if (ctx.it) names.push("IT coordinator");
  return names.length ? names.join(", ") : ctx.role === "admin" ? ROLE_NAME.desk_admin : ROLE_NAME.agent;
}

// The person's own things: role, computers they are signed in on, sign out.
function Account({ ctx, up }: { ctx: Ctx; up?: boolean }) {
  const office = /^(office|accounts|admin|hr|finance|cashier|principal|exam|help|support)[@.]/i.test(ctx.email ?? "");
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-[10px] p-2 hover:bg-[#f3f4f6] max-lg:p-1 [&::-webkit-details-marker]:hidden" title={ctx.email ?? "Account"} aria-label="Your account">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={office ? "/avatars/official.svg" : "/avatars/person.svg"} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[10px] max-lg:h-7 max-lg:w-7" />
        {up && <><span className="min-w-0 flex-1 truncate text-[13px]">{ctx.email ?? "Account"}</span><Icon name="chevron-down" size={14} /></>}
      </summary>
      <div className={`absolute z-40 w-60 overflow-hidden rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)] ${up ? "bottom-full left-0 mb-1" : "right-0 mt-1"}`}>
        <p className="truncate px-3 pt-1 text-[13px] text-cx-text">{ctx.email ?? "Account"}</p>
        <p className="px-3 pb-2 text-[12.5px] text-cx-muted">{roleText(ctx)}</p>
        <Link href="/devices" className="block px-3 py-2 text-[13px] hover:bg-cx-raised">My devices</Link>
        <form action="/auth/signout" method="post">
          <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised"><Icon name="sign-out" size={16} /> Sign out</button>
        </form>
      </div>
    </details>
  );
}

// White side menu and white top bar, the same shell as HR and Finance (owner, 25 Dec 2026).
export function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const items: MenuItem[] = NAV.filter((n) => n.show(ctx)).map(({ href, icon, label, exact, also }) => ({ href, icon, label, exact, also }));
  const requests = items.some((i) => i.href === "/tickets");
  const home = ctx.itOnly ? "/it" : "/home";
  return (
    <div className="min-h-dvh bg-white">
      <div className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-white print:hidden lg:flex">
        <Link href={home} className="flex h-16 shrink-0 items-center px-6"><DeskMark /></Link>
        <aside className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"><SideNav items={items} /></aside>
        <div className="shrink-0 px-3 py-2"><Account ctx={ctx} up /></div>
      </div>

      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-[248px] print:pl-0">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-[#e8eaee] bg-white px-4 print:hidden sm:gap-3 sm:px-6 max-lg:z-30 max-lg:h-14">
          <Link href={home} className="shrink-0 max-sm:hidden lg:hidden"><DeskMark /></Link>
          {ctx.orgs.length > 1 ? (
            <details className="relative min-w-0">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-[9px] px-2 py-1.5 text-[14px] font-medium hover:bg-cx-raised [&::-webkit-details-marker]:hidden">
                <span className="max-w-[260px] truncate">{ctx.org.name}</span><Icon name="chevron-down" size={14} className="shrink-0" />
              </summary>
              <div className="absolute left-0 z-40 mt-1 max-h-[60vh] w-72 overflow-y-auto rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
                {ctx.orgs.map((o) => (
                  <ActionForm key={o.id} action={switchOrg}>
                    <input type="hidden" name="org" value={o.id} />
                    <button className={`flex w-full px-3 py-2 text-left text-[13.5px] hover:bg-cx-raised ${o.id === ctx.org.id ? "font-semibold text-cx-desk" : ""}`} aria-current={o.id === ctx.org.id ? "true" : undefined}><span className="truncate">{o.name}</span></button>
                  </ActionForm>
                ))}
              </div>
            </details>
          ) : <span className="min-w-0 truncate px-2 text-[14px] font-medium lg:max-w-[260px]">{ctx.org.name}</span>}
          {requests && (
            <form action="/tickets" role="search" className="hidden min-w-0 flex-1 sm:max-w-[420px] md:block">
              <input type="hidden" name="view" value="all" />
              <label htmlFor="find" className="sr-only">Find a request by number, name, email or phone</label>
              <input id="find" name="q" type="search" maxLength={80} placeholder="Find a request: number, name, email or phone"
                className="h-9 w-full rounded-[10px] border border-cx-line bg-[#f6f7f9] px-3 text-[13px] text-cx-text outline-none placeholder:text-cx-muted focus:border-cx-desk focus:bg-white" />
            </form>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            {ctx.setUp && !ctx.itOnly && <Suspense fallback={<BellLink />}><Bell ctx={ctx} /></Suspense>}
            <ProductSwitcher current="desk" currentOrg={ctx.org.id} />
            <div className="lg:hidden"><Account ctx={ctx} /></div>
          </div>
        </header>
        <MobileNav items={items} />
        <Banner ctx={ctx} />
        <main className="w-full min-w-0 max-w-[1440px] flex-1 px-4 pb-12 pt-6 sm:px-8">{children}</main>
        <footer className="px-4 pb-20 text-center text-[12px] text-cx-faint print:hidden sm:px-6 lg:pb-5">Powered by Eternity</footer>
      </div>
      <Toaster /><TableTools />
    </div>
  );
}

// Trial and read-only notices; billing links only for those who can act on them.
function Banner({ ctx }: { ctx: Ctx }) {
  const b = ctx.billing, canBill = ctx.isOwner || ctx.isDeskAdmin;
  const cls = "border-b border-cx-line bg-white px-4 py-2.5 text-[13px] text-cx-text-2 print:hidden sm:px-8";
  if (ctx.readOnly) return (
    <div role="status" className={cls}>
      <b className="font-semibold text-cx-text">The trial or plan has ended, so Desk is read-only.</b> Nothing has been deleted.{" "}
      {canBill ? <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">See bills</Link> : "Ask the account owner to pay the open invoice."}
    </div>
  );
  if (b.status === "trial" && b.trialDaysLeft !== null && b.trialDaysLeft <= 5 && canBill) return (
    <div role="status" className={cls}>
      Your free trial ends in {b.trialDaysLeft} {b.trialDaysLeft === 1 ? "day" : "days"}. <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">Choose a plan</Link>
    </div>
  );
  return null;
}
