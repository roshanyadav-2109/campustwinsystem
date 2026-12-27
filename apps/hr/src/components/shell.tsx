import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { SideMenu } from "@/components/side-menu";
import { AreaTabs } from "@/components/area-tabs";
import { MobileNav } from "@/components/mobile-nav";
import { Icon } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { menuFor } from "@/lib/nav";
import { Bell } from "@/components/bell";
import { HelpLink } from "@/components/help-link";

const PREVIEW = process.env.NEXT_PUBLIC_HR_PREVIEW === "1";

// The sidebar, the top bar and the work area.
export function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const menu = menuFor(ctx);

  // One white sidebar and a white top bar, as Cashfree's dashboard: no black bar, no second menu (owner, 25 Dec 2026).
  return (
    <div className="min-h-dvh bg-white">
      <div className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-white lg:flex">
        <Link href={ctx.itOnly ? "/it" : "/home"} className="flex h-16 shrink-0 items-center gap-2.5 px-6">
          {/* the Eternity wordmark with the product's name; the institution under it (owner, 25 Dec 2026) */}
          <span className="min-w-0 leading-tight">
            <span className="flex items-center gap-2" aria-label="Eternity HR">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/eternity-wordmark.webp" alt="" width={77} height={19} className="block h-[19px] w-auto" />
              <span className="text-[15px] font-semibold tracking-[-0.01em] text-[#2459e0]">HR</span>
            </span>
          </span>
          {PREVIEW && <span className="rounded border border-cx-line px-1.5 text-[11px] text-cx-muted">Preview</span>}
        </Link>
        <aside className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-3 pb-6 pt-2">
          <SideMenu menu={menu} />
        </aside>
        <div className="shrink-0 px-3 py-2">
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-[10px] p-2 hover:bg-[#f3f4f6] [&::-webkit-details-marker]:hidden" title={ctx.email ?? "Account"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={/^(office|accounts|admin|hr|finance|cashier|principal|exam)[@.]/i.test(ctx.email ?? "") ? "/avatars/official.svg" : "/avatars/person.svg"} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[10px]" />
            <span className="min-w-0 flex-1 truncate text-[13px]">{ctx.email ?? "Account"}</span>
                            <Icon name="chevron-down" size={14} />
          </summary>
          <div className="absolute bottom-full left-0 z-40 mb-1 w-60 overflow-hidden rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
            <p className="truncate border-b border-cx-line px-3 pb-2 pt-1 text-[12.5px] text-cx-muted">{ctx.email ?? "Account"}</p>
            <Link href="/devices" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">My devices</Link>
            <form action="/auth/signout" method="post">
              <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">
                <Icon name="sign-out" size={16} /> Sign out
              </button>
            </form>
          </div>
        </details>
        </div>
      </div>

      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-[#e8eaee] bg-white px-4 sm:px-6">
          <Link href={ctx.itOnly ? "/it" : "/home"} className="truncate text-[15px] font-semibold lg:hidden">Eternity HR</Link>
          {/* the institution as plain text with a down arrow, as Cloudflare's account switcher (owner, 25 Dec 2026) */}
          {ctx.orgs.length > 1 ? (
            <details className="relative hidden min-w-0 lg:block">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-[9px] px-2 py-1.5 text-[14px] font-medium hover:bg-cx-raised [&::-webkit-details-marker]:hidden">
                <span className="max-w-[260px] truncate">{ctx.org.name}</span><Icon name="chevron-down" size={14} />
              </summary>
              <div className="absolute left-0 z-40 mt-1 max-h-[60vh] w-72 overflow-y-auto rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
                {ctx.orgs.map((o) => (
                  <ActionForm key={o.id} action={switchOrg}>
                    <input type="hidden" name="org" value={o.id} />
                    <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-cx-raised" aria-current={o.id === ctx.org.id ? "true" : undefined}>
                      <span className="min-w-0 flex-1 truncate">{o.name}</span>{o.id === ctx.org.id && <span className="text-[#0b9a4a]" aria-hidden>✓</span>}
                    </button>
                  </ActionForm>
                ))}
              </div>
            </details>
          ) : <span className="hidden max-w-[260px] truncate px-2 text-[14px] font-medium lg:block">{ctx.org.name}</span>}
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <Bell ctx={ctx} />
            <HelpLink />
            {/* Twin AI and Twin Agent at the top right (owner, 25 Dec 2026) */}
            <Suspense fallback={null}><TwinDemoGate ctx={{ product: "hr", role: ctx.isAdmin || ctx.isHrHead ? "admin" : ctx.isOwner ? "owner" : "employee", who: ctx.email ?? "HR", place: ctx.brand.name }} variant="bar" /></Suspense>
            <ProductSwitcher current="hr" currentOrg={ctx.org.id} />
            <form action="/auth/signout" method="post" className="lg:hidden"><button className="rounded-[9px] px-2 py-1.5 text-[13px] hover:bg-cx-raised" title="Sign out"><Icon name="sign-out" size={18} /><span className="sr-only">Sign out</span></button></form>
          </div>
        </header>
        <MobileNav menu={menu} />
        <Banner ctx={ctx} />
        <AreaTabs menu={menu} />
        <main className="w-full min-w-0 flex-1 px-4 pb-12 pt-6 sm:px-8">{children}</main>
        <footer className="px-4 pb-20 text-center text-[12px] text-cx-faint sm:px-6 lg:pb-5">Powered by Eternity</footer>
      </div>
      <Toaster /><TableTools />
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
