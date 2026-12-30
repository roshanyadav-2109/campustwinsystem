import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { AreaTabs } from "@/components/area-tabs";
import { Rail } from "@/components/rail";
import { PhoneMenu, PhoneTabs } from "@/phone/menu";
import { Brand } from "@/components/brand";
import { Pic } from "@/components/pic";
import { Waiting } from "@/components/waiting";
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

  const home = ctx.itOnly ? "/it" : "/home";
  // The person, at the foot of the side bar (top right on a phone).
  const account = (drop: string, size: number) => (
    <details className="relative">
      <summary aria-label="My account" title={ctx.email ?? undefined} className="flex cursor-pointer list-none items-center justify-center rounded-full ring-white/50 hover:ring-4 [&::-webkit-details-marker]:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={/^(office|accounts|admin|hr|finance|cashier|principal|exam)[@.]/i.test(ctx.email ?? "") ? "/avatars/official.svg" : "/avatars/person.svg"} alt="" width={size} height={size} className="shrink-0 rounded-full bg-white" style={{ width: size, height: size }} />
      </summary>
      <div className={`edge absolute z-50 w-64 overflow-hidden rounded-xl bg-white py-1 text-cx-text shadow-[0_8px_28px_rgb(10_30_80/0.16)] ${drop}`}>
        <p className="truncate px-3 py-2 text-[13px] font-medium">{ctx.email ?? "Account"}</p>
        <Link href="/devices" className="flex items-center gap-2 px-3 py-2 text-[13px] hover:bg-cx-hover"><Icon name="laptop" size={17} />My devices</Link>
        <form action="/auth/signout" method="post"><button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-hover"><Icon name="sign-out" size={17} />Sign out</button></form>
      </div>
    </details>
  );

  // One blue frame (top bar and side bar together, as in Admissions) around the white work area (owner, 29 Dec 2026).
  return (
    <div className="min-h-dvh">
      <header className="frame-main sticky top-0 z-30 print:hidden">
        <span aria-hidden="true" className="frame-main frame-corner hidden lg:left-[84px] lg:block" />
        <div className="flex h-14 items-center gap-1.5 px-2.5 sm:gap-3 sm:px-5">
        <PhoneMenu menu={menu} />
        <Link href={home} className="flex shrink-0 items-center text-white lg:pl-1"><Brand white /></Link>
        {PREVIEW && <span className="rounded-md bg-white/20 px-2 py-0.5 text-[12px]">Preview</span>}
        <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
          <Suspense fallback={null}><TwinDemoGate ctx={{ product: "hr", role: ctx.isAdmin || ctx.isHrHead ? "admin" : ctx.isOwner ? "owner" : "employee", who: ctx.email ?? "HR", place: ctx.brand.name }} variant="bar" /></Suspense>
          {ctx.orgs.length > 1 ? (
            <details className="relative min-w-0 max-lg:hidden">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] hover:bg-white/15 [&::-webkit-details-marker]:hidden">
                <span className="max-w-[210px] truncate">{ctx.org.name}</span><Icon name="chevron-down" size={14} />
              </summary>
              <div className="edge absolute right-0 z-40 mt-1 max-h-[60vh] w-72 overflow-y-auto rounded-xl bg-white p-1.5 text-cx-text shadow-[0_8px_28px_rgb(10_30_80/0.16)]">
                {ctx.orgs.map((o) => (
                  <ActionForm key={o.id} action={switchOrg}>
                    <input type="hidden" name="org" value={o.id} />
                    <button className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13.5px] hover:bg-cx-hover" aria-current={o.id === ctx.org.id ? "true" : undefined}>
                      <Pic name="bank" size={24} /><span className="min-w-0 flex-1 truncate">{o.name}</span>{o.id === ctx.org.id && <Icon name="check" size={15} className="text-cx-main" />}
                    </button>
                  </ActionForm>
                ))}
              </div>
            </details>
          ) : <span className="hidden max-w-[220px] truncate text-[13px] text-white/90 xl:inline">{ctx.org.name}</span>}
          <Bell ctx={ctx} />
          <HelpLink />
          <ProductSwitcher current="hr" currentOrg={ctx.org.id} />
          <span className="lg:hidden">{account("right-0 top-full mt-2", 32)}</span>
        </div>
        </div>
        <AreaTabs menu={menu} />
      </header>

      <Rail menu={menu} foot={account("bottom-0 left-[calc(100%+22px)]", 38)} />
      <div className="lg:pl-[84px]">
        <main className="w-full min-w-0 px-4 pb-24 pt-5 lg:pb-12 sm:px-6">
          <Banner ctx={ctx} />
          {children}
        </main>
      </div>
      <Suspense><Waiting /></Suspense><Toaster /><TableTools />
      <PhoneTabs menu={menu} />
    </div>
  );
}

// Trial and read-only notices, for everyone; billing links only for those who can act on them.
function Banner({ ctx }: { ctx: Ctx }) {
  const b = ctx.billing;
  const canBill = ctx.isOwner || ctx.isAdmin;
  if (ctx.readOnly) {
    return (
      <div role="status" className="edge mb-4 rounded-lg px-4 py-2.5 text-[13.5px] text-cx-text-2">
        <b className="font-semibold text-cx-text">{b.status === "paused" ? "This account is suspended." : "The trial or plan has ended, so everything is read-only."}</b>{" "}
        Nothing has been deleted.{" "}
        {canBill ? <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">See billing</Link> : "Ask the account owner to pay the open invoice."}
      </div>
    );
  }
  if (b.status === "trial" && b.trialDaysLeft !== null && b.trialDaysLeft <= 14) {
    return (
      <div role="status" className="edge mb-4 rounded-lg px-4 py-2.5 text-[13.5px] text-cx-text-2">
        Free trial: <b className="font-semibold text-cx-text">{b.trialDaysLeft} {b.trialDaysLeft === 1 ? "day" : "days"} left</b>.{" "}
        {canBill && <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">Choose a plan</Link>}
      </div>
    );
  }
  return null;
}
