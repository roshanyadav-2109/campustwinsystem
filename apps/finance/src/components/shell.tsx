import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { AreaTabs } from "@/components/area-nav";
import { Rail } from "@/components/rail";
import { PhoneMenu } from "@/phone/menu";
import { Brand } from "@/components/brand";
import { Pic } from "@/components/pic";
import { Waiting } from "@/components/waiting";
import { Icon } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { menuFor } from "@/lib/nav";
import { SelectSearch } from "@/components/select-search";
import { GatewayAlertBanner } from "@/components/gateway-alerts";

const ROLE_NAME: Record<string, string> = { owner: "Account owner", finance_head: "Finance Head", accountant: "Accountant", cashier: "Cashier", approver: "Approver", auditor: "Auditor", viewer: "Viewer" };
function roleLabel(ctx: Ctx) {
  const names = ["owner", "finance_head", "accountant", "cashier", "approver", "auditor", "viewer"].filter((r) => ctx.roles.includes(r) && !(r === "viewer" && ctx.roles.length > 1)).map((r) => ROLE_NAME[r]);
  if (ctx.itOnly) return "IT coordinator";
  return names.length ? names.join(", ") + (ctx.it ? ", IT coordinator" : "") : ctx.role === "admin" ? "Finance admin" : ctx.role === "accountant" ? "Accountant" : "Viewer";
}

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
      <div className={`edge absolute z-50 w-64 overflow-hidden rounded-xl bg-white py-1 text-cx-text shadow-[0_8px_28px_rgb(10_60_35/0.16)] ${drop}`}>
        <p className="truncate px-3 pt-2 text-[13px] font-medium">{ctx.email ?? "Account"}</p>
        <p className="px-3 pb-2 text-[12.5px] text-cx-muted">{roleLabel(ctx)}</p>
        <Link href="/devices" className="flex items-center gap-2 px-3 py-2 text-[13px] hover:bg-cx-hover"><Icon name="laptop" size={17} />My devices</Link>
        <form action="/auth/signout" method="post"><button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-hover"><Icon name="sign-out" size={17} />Sign out</button></form>
      </div>
    </details>
  );

  // One green frame (top bar and side bar together, as in Admissions) around the white work area (owner, 29 Dec 2026).
  return (
    <div className="min-h-dvh">
      <header className="frame-main sticky top-0 z-30 flex h-14 items-center gap-1.5 px-2.5 sm:gap-3 sm:px-5 print:hidden">
        <span aria-hidden="true" className="frame-main frame-corner hidden lg:left-[84px] lg:block" />
        <PhoneMenu areas={menu} />
        <Link href={home} className="flex shrink-0 items-center text-white lg:pl-1"><Brand white /></Link>
        {!ctx.itOnly && (
          <form action="/search" role="search" className="relative mx-auto hidden h-9 w-full max-w-[420px] items-center rounded-lg bg-white/15 focus-within:bg-white/25 md:flex">
            <label htmlFor="top-search" className="sr-only">Search by number or name</label>
            <input id="top-search" name="q" type="search" placeholder="Search a number or a name" maxLength={60} className="h-full w-full rounded-lg bg-transparent pl-4 pr-10 text-[13px] text-white outline-none placeholder:text-white/80" />
            <button aria-label="Search" className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/15"><Icon name="search" size={15} /></button>
          </form>
        )}
        <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-2 md:ml-0">
          <Suspense fallback={null}><TwinDemoGate ctx={{ product: "finance", role: ctx.role, who: ctx.email ?? "Finance", place: ctx.org.name }} variant="bar" /></Suspense>
          {ctx.orgs.length > 1 ? (
            <details className="relative min-w-0 max-lg:hidden">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] hover:bg-white/15 [&::-webkit-details-marker]:hidden">
                <span className="max-w-[210px] truncate">{ctx.org.name}</span><Icon name="chevron-down" size={14} />
              </summary>
              <div className="edge absolute right-0 z-40 mt-1 max-h-[60vh] w-72 overflow-y-auto rounded-xl bg-white p-1.5 text-cx-text shadow-[0_8px_28px_rgb(10_60_35/0.16)]">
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
          {!ctx.itOnly && <Link href="/search" aria-label="Search" className="flex h-9 w-9 items-center justify-center rounded-lg md:hidden"><Icon name="search" size={19} /></Link>}
          <ProductSwitcher current="finance" currentOrg={ctx.org.id} />
          <span className="lg:hidden">{account("right-0 top-full mt-2", 32)}</span>
        </div>
      </header>

      <Rail areas={menu} foot={account("bottom-0 left-[calc(100%+22px)]", 38)} />
      <div className="lg:pl-[84px]">
        <main className="w-full min-w-0 px-4 pb-12 pt-5 sm:px-6">
          {ctx.readOnly && (
            <p role="status" className="mb-4 edge rounded-lg bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
              <b className="font-semibold text-cx-text">These books are read-only.</b> The trial or plan has ended. Everything can be read and nothing has been deleted.{" "}
              {(ctx.isOwner || ctx.isHead) ? <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">See billing</Link> : "Ask the account owner to pay the open invoice."}
            </p>
          )}
          {!ctx.readOnly && ctx.billing.status === "trial" && ctx.billing.trialDaysLeft !== null && ctx.billing.trialDaysLeft <= 5 && (ctx.isOwner || ctx.isHead) && (
            <p role="status" className="mb-4 edge rounded-lg bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
              Your free trial ends in {ctx.billing.trialDaysLeft} {ctx.billing.trialDaysLeft === 1 ? "day" : "days"}. <Link href="/settings/billing" className="font-medium text-cx-link hover:underline">Choose a plan</Link>
            </p>
          )}
          {(ctx.isOwner || ctx.isHead) && <GatewayAlertBanner db={ctx.db} orgId={ctx.org.id} />}
          {/* the tabs of Fees are drawn by the fee layout: some of them depend on the edition of the books */}
          <AreaTabs areas={menu} skip="fees" />
          {children}
        </main>
      </div>
      <Suspense><Waiting /></Suspense><Toaster /><TableTools />
      <SelectSearch />
    </div>
  );
}
