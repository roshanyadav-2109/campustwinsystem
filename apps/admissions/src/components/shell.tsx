import { Suspense } from "react";
import Link from "next/link";
import { Waiting } from "@/components/waiting";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { Rail, type RailGroup } from "@/components/rail";
import { PhoneMenu } from "@/phone/menu";
import { Icon, type IconName } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { FrameTabs } from "@/components/tabs";
import { TableTools } from "@/components/table-tools";
import { NAV, GROUP_ORDER } from "@/lib/nav";
import { aiOf, rupees, short } from "@/lib/ai";
import { Brand } from "@/components/brand";
import { CoinPill } from "@/components/coins";
import { RechargeForm } from "@/components/ai-offer";
import { Panel } from "@/components/panel";
import { Face } from "@/components/dash/marks";

import { ROLE_NAME, progWord } from "@/lib/roles";
function roleLabel(ctx: Ctx) {
  const names = ["owner", "head", "counsellor", "verifier", "viewer"].filter((r) => ctx.roles.includes(r)).map((r) => ROLE_NAME[r]);
  return names.length ? names.join(", ") : "Signed in";
}

const GROUP_ICON: Record<string, IconName> = { Enquiries: "guardians", Applications: "files", Selection: "ranking", Offers: "gift", Reports: "overview", Intelligence: "sparkle", "Set-up": "settings", Organisation: "institution" };

// One blue frame (top bar and side bar together, as in CampusTwin) around the white work area. The person sits at the foot of the side bar,
// the AI wallet with its recharge in the top bar.
export async function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const ai = ctx.isHead ? await aiOf(ctx) : null;
  const visible = NAV.filter((e) => e.show(ctx));
  const groups: RailGroup[] = [
    { label: "Home", icon: "home", items: [{ href: "/home", icon: "home", label: "Home", exact: true }] },
    ...GROUP_ORDER.map((g) => ({
      label: g as string, icon: GROUP_ICON[g],
      items: visible.filter((e) => e.group === g).map((e) => ({ href: e.href, icon: e.icon, exact: e.exact, label: e.href === "/setup/programmes" ? progWord(ctx.brand.kind, true) : e.label })),
    })).filter((g) => g.items.length > 0),
  ];

  const account = (drop: string, size: number) => (
    <details className="relative">
      <summary aria-label="My account" title={ctx.email ?? undefined} className="flex cursor-pointer list-none items-center justify-center rounded-full ring-white/50 hover:ring-4"><Face name={ctx.email ?? "Account"} size={size} /></summary>
      <div className={`edge absolute z-50 w-64 overflow-hidden rounded-xl bg-white py-1 text-cx-text shadow-[0_8px_28px_rgb(20_40_90/0.16)] ${drop}`}>
        <p className="truncate px-3 pt-2 text-[13px] font-medium">{ctx.email ?? "Account"}</p>
        <p className="px-3 pb-2 text-[12.5px] text-cx-muted">{roleLabel(ctx)}</p>
        <Link href="/devices" className="flex items-center gap-2 px-3 py-2 text-[13px] hover:bg-cx-raised"><Icon name="laptop" size={17} />My devices</Link>
        <form action="/auth/signout" method="post"><button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised"><Icon name="sign-out" size={17} />Sign out</button></form>
      </div>
    </details>
  );

  return (
    <div className="min-h-dvh">
      <header className="frame-blue sticky top-0 z-30 print:hidden">
        <span aria-hidden="true" className="frame-blue frame-corner hidden lg:block lg:left-[84px]" />
        <div className="flex h-14 items-center gap-1.5 px-2.5 sm:gap-3 sm:px-5">
        <PhoneMenu groups={groups} />
        <Link href="/home" className="flex shrink-0 items-center lg:pl-1"><Brand white short h={20} className="text-[18px] text-white" />        </Link>
        {ctx.isOffice && (
          <form action="/leads" className="relative mx-auto hidden h-9 w-full max-w-[420px] items-center rounded-lg bg-white/15 focus-within:bg-white/25 md:flex" role="search">
            <input name="q" placeholder="Search name, phone or number" aria-label="Search enquiries" className="h-full w-full rounded-lg bg-transparent pl-4 pr-10 text-[13px] text-white placeholder:text-white/80 outline-none" />
            <button aria-label="Search" className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/15"><Icon name="search" size={15} /></button>
          </form>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 md:ml-0 md:gap-3">
          {ai && (
            <span className="flex shrink-0 items-center gap-1.5 sm:mr-1 sm:gap-2">
              <Link href="/ai" className="flex items-center gap-3" aria-label={`AI wallet: ${short(ai.tokens_left ?? 0)} tokens, ${rupees(ai.balance_paise ?? 0)}`}>
                <CoinPill kind="token">{short(ai.tokens_left ?? 0)}</CoinPill>
                <span className="hidden sm:inline-flex"><CoinPill kind="rupee">{rupees(ai.balance_paise ?? 0, true)}</CoinPill></span>
              </Link>
              <Panel title="Recharge wallet" label="Recharge" className="hidden h-8 w-8 items-center justify-center rounded-full min-[385px]:flex bg-[linear-gradient(180deg,#2fd27f,#12a35a)] text-white hover:brightness-105" button={<Icon name="arrow-up" size={18} />}><RechargeForm s={ai} /></Panel>
            </span>
          )}
          {ctx.isOffice && <Link href="/leads" aria-label="Search enquiries" className="flex h-9 w-9 items-center justify-center rounded-lg md:hidden"><Icon name="search" size={19} /></Link>}
          {ctx.orgs.length > 1 ? (
            <ActionForm action={switchOrg} className="flex items-center gap-2">
              <label htmlFor="org" className="sr-only">Organisation</label>
              <select id="org" name="org" defaultValue={ctx.org.id} className="h-8 max-w-[200px] truncate rounded-md bg-white px-2 text-[13px] text-cx-text">
                {ctx.orgs.map((o) => <option key={o.id} value={o.id} className="text-cx-text">{o.name}</option>)}
              </select>
              <button className="h-8 rounded-md bg-white/15 px-2.5 text-[12.5px] hover:bg-white/25">Open</button>
            </ActionForm>
          ) : (
            <span className="hidden max-w-[220px] truncate text-[13px] text-white/90 xl:inline">{ctx.org.name}</span>
          )}
          <ProductSwitcher current="admissions" currentOrg={ctx.org.id} />
          <span className="lg:hidden">{account("right-0 top-full mt-2", 32)}</span>
        </div>
        </div>
        <FrameTabs head={ctx.isHead} office={ctx.isOffice} />
      </header>

      <Rail groups={groups} foot={account("bottom-0 left-[calc(100%+22px)]", 38)} />
      <div className="lg:pl-[84px]">
        <main className="w-full min-w-0 px-4 pb-12 pt-5 sm:px-6">
          {ctx.readOnly && (
            <p role="status" className="mb-4 edge rounded-lg bg-white px-4 py-2.5 text-[13.5px] text-cx-text-2">
              <b className="font-semibold text-cx-text">Eternity Admissions is read-only for this institution.</b> The trial or plan has ended. Everything can be read and nothing has been deleted.{" "}
              Ask the account owner to pay the open invoice.
            </p>
          )}
          {!ctx.readOnly && ctx.billing.status === "trial" && ctx.billing.trialDaysLeft !== null && ctx.billing.trialDaysLeft <= 5 && ctx.isHead && (
            <p role="status" className="mb-4 edge rounded-lg bg-white px-4 py-2.5 text-[13.5px] text-cx-text-2">
              Your free trial ends in {ctx.billing.trialDaysLeft} {ctx.billing.trialDaysLeft === 1 ? "day" : "days"}. Ask the account owner to choose a plan with Eternity.
            </p>
          )}
          {children}
        </main>
      </div>
      <Suspense><Waiting /></Suspense><Toaster /><TableTools />
    </div>
  );
}
