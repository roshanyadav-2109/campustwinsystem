import Link from "next/link";
import { Suspense } from "react";
import { ProductSwitcher } from "@/components/product-switcher";
import type { OpsCtx } from "@/lib/context";
import { SideMenu } from "@/components/side-menu";
import { AreaTabs } from "@/components/area-tabs";
import { MobileNav } from "@/components/mobile-nav";
import { Icon } from "@/components/icons";
import { Toaster, ActionForm } from "@/components/action-form";
import { TableTools } from "@/components/table-tools";
import { menuFor } from "@/lib/nav";
import { Bell } from "@/components/bell";
import { switchCampus, switchInstitution } from "@/app/(app)/actions";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const drop = "z-40 overflow-hidden rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)]";
const dropRow = "flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-cx-raised";

// One white side menu, a white top bar and the work area, the same frame as Eternity HR and Finance.
export function Shell({ ctx, children }: { ctx: OpsCtx; children: React.ReactNode }) {
  const menu = menuFor(ctx);
  const home = menu.areas[0]?.pages[0].href ?? "/home";
  const who = ctx.staff.name || ctx.email || "Account";
  const account = (
    <>
      <a href={`https://${ctx.school.slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/dashboard`} className={dropRow}>Open CampusTwin</a>
      <Link href="/devices" className={dropRow}>My devices</Link>
      <form action="/auth/signout" method="post">
        <button className={dropRow}><Icon name="sign-out" size={16} /> Sign out</button>
      </form>
    </>
  );

  return (
    <div className="min-h-dvh bg-white [--mnav:57px] lg:[--mnav:0px] print:[--mnav:0px]">
      <div className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-white lg:flex print:hidden">
        <Link href={home} className="flex h-16 shrink-0 items-center gap-2 px-6" aria-label="Eternity Operations">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eternity-wordmark.webp" alt="" width={77} height={19} className="block h-[19px] w-auto" />
          <span className="text-[15px] font-semibold tracking-[-0.01em] text-cx-accent">Operations</span>
        </Link>
        <aside className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Suspense fallback={null}><SideMenu menu={menu} /></Suspense>
        </aside>
        <div className="shrink-0 px-3 py-2">
          <details className="relative">
            <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-[10px] p-2 hover:bg-[#f3f4f6] [&::-webkit-details-marker]:hidden" title={ctx.email ?? who}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/avatars/person.svg" alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[10px]" />
              <span className="min-w-0 flex-1 truncate text-[13px]">{who}</span>
              <Icon name="chevron-down" size={14} />
            </summary>
            <div className={`absolute bottom-full left-0 mb-1 w-60 ${drop}`}>{account}</div>
          </details>
        </div>
      </div>

      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-[248px] print:pl-0">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-[#e8eaee] bg-white px-4 sm:px-6 print:hidden">
          <Place ctx={ctx} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Bell ctx={ctx} />
            <ProductSwitcher current="ops" currentOrg={ctx.school.slug} />
          </div>
        </header>
        <Suspense fallback={null}>
          <MobileNav menu={menu}>
            <section aria-label="Account" className="border-t border-cx-line pt-2">
              <p className="truncate px-3 pb-1 text-[12.5px] text-cx-muted">{who}</p>
              {account}
            </section>
          </MobileNav>
        </Suspense>
        {ctx.readOnly && (
          <p role="status" className="bg-cx-block px-4 py-2 text-[13px] text-cx-text-2 sm:px-8 print:hidden">You can look at everything here, but not change it.</p>
        )}
        <Suspense fallback={null}><AreaTabs menu={menu} /></Suspense>
        <main className="w-full min-w-0 flex-1 px-4 pb-12 pt-6 sm:px-8 print:p-0">{children}</main>
        <footer className="px-4 pb-20 text-center text-[12px] text-cx-muted sm:px-6 lg:pb-5 print:hidden">Powered by Eternity</footer>
      </div>
      <Toaster /><TableTools />
    </div>
  );
}

// The campus or institution in the top bar: plain text, with a list when there is more than one to work in.
function Place({ ctx }: { ctx: OpsCtx }) {
  const name = ctx.school.name;
  const many = ctx.universityAdmin
    ? ctx.campuses.map((o) => ({ value: String(o.id), name: o.name, on: o.id === ctx.school.id }))
    : ctx.institutions.map((o) => ({ value: o.slug, name: o.name, on: o.slug === ctx.school.slug }));
  if (many.length < 2) return <span className="min-w-0 truncate text-[14px] font-medium sm:max-w-[360px] sm:px-2">{name}</span>;
  return (
    <details key={ctx.school.id} className="relative min-w-0">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-[9px] py-1.5 text-[14px] font-medium hover:bg-cx-raised sm:px-2 [&::-webkit-details-marker]:hidden" title={ctx.universityAdmin ? "Change campus" : "Change institution"}>
        <span className="min-w-0 truncate sm:max-w-[360px]">{name}</span><Icon name="chevron-down" size={14} className="shrink-0" />
      </summary>
      <div className={`absolute left-0 mt-1 max-h-[60vh] w-72 max-w-[calc(100vw-2rem)] ${drop} !overflow-y-auto`}>
        {many.map((o) => (
          <ActionForm key={o.value} action={ctx.universityAdmin ? switchCampus : switchInstitution}>
            <input type="hidden" name={ctx.universityAdmin ? "campus" : "org"} value={o.value} />
            <button className={`${dropRow} ${o.on ? "font-medium text-cx-accent" : ""}`} aria-current={o.on ? "true" : undefined}><span className="min-w-0 flex-1 truncate">{o.name}</span></button>
          </ActionForm>
        ))}
      </div>
    </details>
  );
}
