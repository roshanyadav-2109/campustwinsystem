import Link from "next/link";
import { TwinDemoGate } from "@/components/twin-demo/gate";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { NavLink, NavGroup } from "@/components/nav-link";
import type { IconName } from "@/components/icons";
import { Icon } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { NAV, GROUP_ORDER } from "@/lib/nav";
import { SelectSearch } from "@/components/select-search";
import { GatewayAlertBanner } from "@/components/gateway-alerts";
import { cookies } from "next/headers";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { VIEW_COOKIE, readView } from "@/lib/money-view";
import { ViewPanel, type Rate } from "@/components/view-panel";

const GROUP_ICON: Record<string, IconName> = { "Money in": "admissions", "Money out": "sign-out", Books: "library", Fees: "fees", Banking: "institution", Tax: "classes", "Assets and budgets": "briefcase", Reports: "overview", Organisation: "settings", IT: "pulse" };

const ROLE_NAME: Record<string, string> = { owner: "Account owner", finance_head: "Finance Head", accountant: "Accountant", cashier: "Cashier", approver: "Approver", auditor: "Auditor", viewer: "Viewer" };
function roleLabel(ctx: Ctx) {
  const names = ["owner", "finance_head", "accountant", "cashier", "approver", "auditor", "viewer"].filter((r) => ctx.roles.includes(r) && !(r === "viewer" && ctx.roles.length > 1)).map((r) => ROLE_NAME[r]);
  if (ctx.itOnly) return "IT coordinator";
  return names.length ? names.join(", ") + (ctx.it ? ", IT coordinator" : "") : ctx.role === "admin" ? "Finance admin" : ctx.role === "accountant" ? "Accountant" : "Viewer";
}

// The sidebar, the top bar and the work area.
export async function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  // "Currency and format" in the sidebar (owner, 25 Dec 2026): the institution's exchange rates and this browser's choice
  const [rateQ, jar] = await Promise.all([
    ctx.itOnly ? Promise.resolve({ data: [] }) : loose(ctx.db).from("fx_rate").select("currency, on_date, rate").eq("org_id", ctx.org.id).order("on_date", { ascending: false }).limit(300),
    cookies(),
  ]);
  const rates: Rate[] = [];
  for (const r of ((rateQ as { data: { currency: string; on_date: string; rate: number }[] | null }).data ?? [])) if (!rates.some((x) => x.currency === r.currency)) rates.push({ currency: r.currency, rate: Number(r.rate), on: fmtDate(r.on_date) });
  const want = readView(jar.get(VIEW_COOKIE)?.value);
  const view = want.cur === "INR" || rates.some((r) => r.currency === want.cur) ? want : { ...want, cur: "INR" };
  const visible = NAV.filter((e) => e.show(ctx));
  const nav = (
    <>
      {!ctx.itOnly && <div className="flex gap-1 lg:block"><NavLink href="/home" icon="home" label="Home" exact /></div>}
      {GROUP_ORDER.map((g) => {
        const items = visible.filter((e) => e.group === g);
        if (!items.length) return null;
        return (
          <NavGroup key={g} label={g} icon={GROUP_ICON[g] ?? "overview"} hrefs={items.map((e) => e.href)}>
            {items.map((e) => <NavLink key={e.href} href={e.href} icon={e.icon} label={e.label} exact={e.exact} />)}
          </NavGroup>
        );
      })}
    </>
  );

  // One white sidebar and a white top bar, as Cashfree's dashboard: no black bar, no second menu (owner, 25 Dec 2026).
  return (
    <div className="min-h-dvh bg-white">
      <div className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-white lg:flex">
        <Link href={ctx.itOnly ? "/it" : "/home"} className="flex h-16 shrink-0 items-center gap-2.5 px-6">
          {/* the Eternity wordmark with the product's name (owner, 25 Dec 2026) */}
          <span className="min-w-0 leading-tight">
            <span className="flex items-center gap-2" aria-label="Eternity Finance">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/eternity-wordmark.webp" alt="" width={77} height={19} className="block h-[19px] w-auto" />
              <span className="text-[15px] font-semibold tracking-[-0.01em] text-[#0b9a4a]">Finance</span>
            </span>
          </span>
        </Link>
        <aside className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-3 pb-6">
          <nav>{nav}</nav>
          {!ctx.itOnly && <NavGroup label="Currency and format" icon="fees" hrefs={[]}><ViewPanel view={view} rates={rates} stacked /></NavGroup>}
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
            <p className="px-3 py-2 text-[12px] text-cx-muted">Your role: {roleLabel(ctx)}</p>
            <form action="/auth/signout" method="post">
              <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">
                <Icon name="sign-out" size={16} /> Sign out
              </button>
            </form>
          </div>
        </details>
        </div>
      </div>

      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-[#e8eaee] bg-white px-4 sm:px-6">
          <Link href={ctx.itOnly ? "/it" : "/home"} className="text-[15px] font-semibold lg:hidden">Eternity Finance</Link>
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
          {ctx.itOnly ? <div className="flex-1" /> : <form action="/search" role="search" className="min-w-0 flex-1 sm:max-w-[420px]">
            <label htmlFor="top-search" className="sr-only">Search by number, party or payer</label>
            <input id="top-search" name="q" type="search" placeholder="Search number, party or payer" maxLength={60}
              className="h-10 w-full rounded-[10px] border border-transparent bg-[#f1f2f5] px-3.5 text-[13.5px] text-cx-text outline-none placeholder:text-cx-muted focus:border-cx-line-strong focus:bg-white" />
          </form>}
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {/* Twin AI and Twin Agent at the top right (owner, 25 Dec 2026) */}
            <Suspense fallback={null}><TwinDemoGate ctx={{ product: "finance", role: ctx.role, who: ctx.email ?? "Finance", place: ctx.org.name }} variant="bar" /></Suspense>
            <ProductSwitcher current="finance" currentOrg={ctx.org.id} />
            <form action="/auth/signout" method="post" className="lg:hidden"><button className="rounded-[9px] px-2 py-1.5 text-[13px] hover:bg-cx-raised" title="Sign out"><Icon name="sign-out" size={18} /><span className="sr-only">Sign out</span></button></form>
          </div>
        </header>
        <nav className="sticky top-16 z-20 flex gap-1 overflow-x-auto border-b border-cx-line bg-white px-2 py-1.5 lg:hidden">{nav}</nav>
        <main className="w-full min-w-0 px-4 pb-12 pt-6 sm:px-8">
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
