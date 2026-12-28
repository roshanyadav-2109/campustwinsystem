import Link from "next/link";
import { ProductSwitcher } from "@/components/product-switcher";
import type { Ctx } from "@/lib/context";
import { Rail, type RailGroup } from "@/components/rail";
import { PhoneMenu } from "@/phone/menu";
import { Icon, type IconName } from "@/components/icons";
import { switchOrg } from "@/app/(app)/actions";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { NAV, GROUP_ORDER } from "@/lib/nav";
import { aiOf } from "@/lib/ai";
import { Face } from "@/components/dash/marks";

import { ROLE_NAME, progWord } from "@/lib/roles";
function roleLabel(ctx: Ctx) {
  const names = ["owner", "head", "counsellor", "verifier", "viewer"].filter((r) => ctx.roles.includes(r)).map((r) => ROLE_NAME[r]);
  return names.length ? names.join(", ") : "Signed in";
}

const GROUP_ICON: Record<string, IconName> = { Enquiries: "guardians", Applications: "exams", Selection: "classes", Offers: "admissions", Reports: "overview", "Set-up": "settings", Organisation: "institution" };

// White top bar, a slim blue rail with one mark for each part of the work, and the white work area.
export async function Shell({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  const ai = ctx.isHead ? await aiOf(ctx) : null;
  const visible = NAV.filter((e) => e.show(ctx) && (e.href !== "/ai" || ai));
  const groups: RailGroup[] = [
    { label: "Home", icon: "home", items: [{ href: "/home", icon: "home", label: "Home", exact: true }] },
    ...GROUP_ORDER.map((g) => ({
      label: g as string, icon: GROUP_ICON[g],
      items: visible.filter((e) => e.group === g).map((e) => ({ href: e.href, icon: e.icon, exact: e.exact, label: e.href === "/setup/programmes" ? progWord(ctx.brand.kind, true) : e.label })),
    })).filter((g) => g.items.length > 0),
  ];

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b-[0.5px] border-cx-edge bg-white px-3 text-cx-text sm:px-5">
        <PhoneMenu groups={groups} />
        <Link href="/home" className="flex shrink-0 items-baseline gap-1.5">
          <span className="text-[18px] font-bold tracking-[-0.03em]">Eternity</span>
          <span className="hidden text-[18px] tracking-[-0.02em] text-cx-blue sm:inline">Admissions</span>
        </Link>
        {ctx.isOffice && (
          <form action="/leads" className="edge relative mx-auto hidden h-9 w-full max-w-[420px] items-center rounded-lg md:flex" role="search">
            <input name="q" placeholder="Search name, phone or number" aria-label="Search enquiries" className="h-full w-full rounded-lg bg-transparent pl-4 pr-10 text-[13px] text-cx-text placeholder:text-cx-muted outline-none" />
            <button aria-label="Search" className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-full text-cx-text hover:bg-cx-hover"><Icon name="search" size={15} /></button>
          </form>
        )}
        <div className="ml-auto flex min-w-0 items-center gap-2 md:ml-0">
          {ctx.isOffice && <Link href="/leads" aria-label="Search enquiries" className="flex h-9 w-9 items-center justify-center rounded-lg md:hidden"><Icon name="search" size={19} /></Link>}
          {ctx.orgs.length > 1 ? (
            <ActionForm action={switchOrg} className="flex items-center gap-2">
              <label htmlFor="org" className="sr-only">Organisation</label>
              <select id="org" name="org" defaultValue={ctx.org.id} className="max-w-[220px] truncate edge h-8 rounded-md bg-white px-2 text-[13px] text-cx-text">
                {ctx.orgs.map((o) => <option key={o.id} value={o.id} className="text-cx-text">{o.name}</option>)}
              </select>
              <button className="edge h-8 rounded-md px-2.5 text-[12.5px] hover:bg-cx-hover">Open</button>
            </ActionForm>
          ) : (
            <span className="hidden max-w-[220px] truncate text-[13px] text-cx-text-2 xl:inline">{ctx.org.name}</span>
          )}
          <span className="[&>details>summary]:!text-cx-text-2 [&>details>summary:hover]:!bg-cx-hover"><ProductSwitcher current="admissions" currentOrg={ctx.org.id} /></span>
          <details className="relative">
            <summary aria-label="My account" className="flex cursor-pointer list-none items-center rounded-full"><Face name={ctx.email ?? "Account"} size={32} /></summary>
            <div className="absolute right-0 edge mt-2 w-60 overflow-hidden rounded-xl bg-white py-1 text-cx-text">
              <p className="truncate px-3 pt-2 text-[13px] font-medium">{ctx.email ?? "Account"}</p>
              <p className="px-3 pb-2 text-[12.5px] text-cx-muted">{roleLabel(ctx)}</p>
              <form action="/auth/signout" method="post">
                <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised">
                  <Icon name="sign-out" size={16} /> Sign out
                </button>
              </form>
            </div>
          </details>
        </div>
      </header>

      <Rail groups={groups} />
      <div className="lg:pl-[60px]">
        <main className="mx-auto w-full max-w-[1480px] min-w-0 px-4 pb-12 pt-5 sm:px-6">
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
      <Toaster /><TableTools />
    </div>
  );
}
