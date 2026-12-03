"use client";
import { TalkUnreadBadge } from "@/components/talk/unread-badge";
import { Suspense, useEffect, useState } from "react";
import { setPdfSchool } from "@/lib/pdf";
import Link from "@/components/ui/hover-link";
import { usePathname, useSearchParams } from "next/navigation";
import { SearchBox } from "@/components/search-box";
import { NavProgress } from "@/components/nav-progress";
import { cn } from "@/lib/utils";
import { switchView as switchViewAction } from "@/app/dashboard/switch-view-action";
import { navFor, type NavRole } from "@/lib/nav";
import { NAV_GROUPS } from "@/core/routes";
import type { MenuTrim } from "@/lib/nav";
import type { Edition } from "@/core/edition";
import { useT } from "@/i18n/provider";
import { SchoolEmblem } from "@/components/brand";
import { SCHOOL } from "@/lib/school";
import { ManageIcon } from "@/components/icons";
import { Icon as SetIcon, type IconName } from "@/components/console/icons";
import type { NavGroup } from "@/core/routes";

// Desktop icon strip (office, principal, management): one entry per menu group,
// the group's pages in the panel beside it. docs/design/campustwin/README.md
// Icons: the Figma-drawn Eternity set (src/components/console/icons.tsx), never an icon library.
const RAIL: Record<NavGroup, { label: string; icon: IconName }> = {
  home: { label: "Home", icon: "home" },
  academics: { label: "Academics", icon: "classes" },
  students: { label: "Students", icon: "students" },
  fees: { label: "Fees", icon: "fees" },
  campus: { label: "Campus", icon: "campuses" },
  staff: { label: "Staff", icon: "staff" },
  duties: { label: "Duties", icon: "briefcase" },
  settings: { label: "Settings", icon: "settings" },
};
const RAIL_ROLES: NavRole[] = ["office", "principal", "management"];
import { SignOutModal } from "@/components/dashboards/profile-menu";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ProductSwitcher } from "@/components/product-switcher";
import { phoneBarHrefs } from "@/lib/phone-bar";
import { useChosenChild, setChosenChild, withChild, CHILD_KEY } from "@/lib/chosen-child";
import { DashboardIcon } from "@/components/icons";

// A parent who opens a page for one child (?child= in the address, or a page's own child picker) keeps that
// child for the next pages. Runs only when the address changes, so two open tabs never fight over it.
function ChildFromUrl() {
  const asked = Number(useSearchParams().get("child"));
  useEffect(() => {
    if (!Number.isInteger(asked) || asked <= 0) return;
    let stored = 0;
    try { stored = Number(localStorage.getItem(CHILD_KEY)); } catch { /* storage unavailable */ }
    if (stored !== asked) setChosenChild(asked);
  }, [asked]);
  return null;
}

// The standard three-line menu button, drawn plainly rather than from the illustrated set.
function HamburgerIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

// The notifications bell, drawn plainly like the menu button.
function BellIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" /><path d="M10 20.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

export function AppShell({
  name,
  role,
  types = [],
  trim,
  roleLabel,
  modules,
  edition,
  institutions = [],
  brand,
  university,
  unread = 0,
  talkName = null,
  talkHref = null,
  switchView = null,
  opsHref = null,
  children,
}: {
  name: string;
  role: NavRole;
  types?: string[];
  /** Pages left out of the menu here, and the "My responsibilities" heading (src/lib/menu-trim.ts). */
  trim?: MenuTrim;
  roleLabel: string;
  modules?: Record<string, boolean>;
  edition: Edition;
  /** Every institution this person belongs to (more than one = a switcher). */
  institutions?: { name: string; slug: string; role: string; current: boolean }[];
  brand?: { name: string; place: string | null; logo: string | null; monogram: string | null };
  university?: { name: string; activeCampusName: string | null } | null;
  /** Unread notifications, for the bell. */
  unread?: number;
  /** The institution's TALK forum name ("TALK SNU"), shown for the TALK menu item. */
  talkName?: string | null;
  /** TALK's own address, where the menu item goes (null: /dashboard/talk). */
  talkHref?: string | null;
  /** Staff who are also a parent here: the other view (0271). */
  switchView?: "staff" | "guardian" | null;
  /** Eternity Operations (ops.campustwin.org) for this institution: one menu link for its operations staff (0430). */
  opsHref?: string | null;
  children: React.ReactNode;
}) {
  const bName = brand?.name || SCHOOL.name;
  const bPlace = brand?.place ?? SCHOOL.place;
  // Every PDF download uses this institution's name on its letterhead.
  useEffect(() => { setPdfSchool(bPlace ? `${bName}, ${bPlace}` : bName); }, [bName, bPlace]);
  const bLogo = brand?.logo ?? undefined;
  const bMono = brand?.monogram ?? undefined;
  const t = useT();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const items = navFor(role, modules, edition, types, trim);
  // a parent's chosen child follows them: links to pages that read ?child= carry it (src/lib/chosen-child.ts)
  const chosen = useChosenChild();
  const child = role === "guardian" ? chosen : null;
  const hrefFor = (href: string) => withChild(href, child);
  // phones: Home, the role's three daily pages and Menu at the bottom of the screen
  const barItems = role === "transport" ? [] : phoneBarHrefs(role, edition, items.map((i) => i.href))
    .map((h) => items.find((i) => i.href === h)!).filter(Boolean);

  // Desktop side menu can be hidden from the top bar for more room.
  const [collapsed, setCollapsed] = useState(false);
  const toggleCollapsed = () => setCollapsed((c) => !c);

  // Everyone gets search; staff search people and classes, families search
  // pages and notices (and their own children).
  const isStaffRole = role === "principal" || role === "office" || role === "class_teacher" || role === "subject_teacher";

  const isDashboard = pathname === "/dashboard";

  // Longest matching prefix wins, so /transport/riders lights up its own entry
  // and not the /transport one above it. The "/" boundary keeps a href from
  // matching a sibling that merely starts with the same letters.
  const matches = (href: string) =>
    href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(`${href}/`);
  const activeHref = items
    .map((i) => i.href)
    .filter(matches)
    .sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === activeHref;

  const universityActive = pathname === "/dashboard/university" || pathname.startsWith("/dashboard/university/");
  const navList = (
    <nav className="flex flex-col gap-0.5 p-3">
      {university && (
        <Link
          href="/dashboard/university"
          onClick={() => setOpen(false)}
          aria-current={universityActive ? "page" : undefined}
          className={cn(
            "group relative mb-1 flex flex-col gap-0.5 rounded-sm border border-hair px-3 py-2 text-[13px] transition-colors",
            universityActive ? "bg-panel" : "hover:bg-panel",
          )}
        >
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted">University</span>
          <span className="font-semibold text-ink-900">{university.name}</span>
          {university.activeCampusName && (
            <span className="text-[12px] text-ink-500">In: {university.activeCampusName} · switch</span>
          )}
        </Link>
      )}
      {NAV_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g);
        // operations staff: their hostel, transport, library, gate and store desks are in Eternity Operations (one link out)
        const opsHere = g === "campus" && !!opsHref;
        if (!list.length && !opsHere) return null;
        return (
          <div key={g} className={cn(g === "settings" && "mt-2 border-t border-hair pt-2", g !== "home" && g !== "settings" && "mt-3")}>
            {g !== "home" && g !== "settings" && (
              <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{t(`navGroup.${g}`)}</div>
            )}
            {list.map((item) => {
              const active = isActive(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href + item.labelKey}
                  href={item.labelKey === "nav.talk" && talkHref ? talkHref : hrefFor(item.href)}
                  // TALK is its own site: it opens in a new tab
                  target={item.labelKey === "nav.talk" && talkHref ? "_blank" : undefined}
                  rel={item.labelKey === "nav.talk" && talkHref ? "noopener" : undefined}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex min-h-11 items-center gap-3 rounded-sm px-3 py-2 text-[15px] transition-colors lg:min-h-0 lg:text-[14px]",
                    active ? "font-semibold text-ink-900" : "font-normal text-ink-500 hover:text-ink-900",
                  )}
                >
                  {active ? (
                    <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[#0F6CBD]" />
                  ) : (
                    <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[rgb(156,163,175)] opacity-0 transition-opacity group-hover:opacity-100" />
                  )}
                  <Icon size={20} active={active} />
                  {item.labelKey === "nav.talk" && talkName ? talkName : t(item.labelKey)}
                  {item.labelKey === "nav.talk" && talkName && <TalkUnreadBadge />}
                </Link>
              );
            })}
            {opsHere && (
              <a
                href={opsHref!}
                title="Hostel, mess, transport, library, front desk, gate and stores: opens Eternity Operations"
                className="group relative flex items-center gap-3 rounded-sm px-3 py-2 text-[14px] font-normal text-ink-500 transition-colors hover:text-ink-900"
              >
                <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[rgb(156,163,175)] opacity-0 transition-opacity group-hover:opacity-100" />
                <ManageIcon size={20} active={false} />
                Operations
              </a>
            )}
          </div>
        );
      })}
    </nav>
  );

  // Desktop icon strip + panel for office, principal and management.
  const railMode = RAIL_ROLES.includes(role);
  const railGroups = NAV_GROUPS.filter((g) => items.some((i) => i.group === g) || (g === "campus" && !!opsHref));
  const activeGroup = items.find((i) => i.href === activeHref)?.group;
  const [pickedGroup, setPickedGroup] = useState<NavGroup | null>(null);
  useEffect(() => { setPickedGroup(null); }, [pathname]);
  const shownGroup: NavGroup = pickedGroup ?? activeGroup ?? railGroups[0] ?? "home";

  const rail = (
    <nav aria-label="Areas" className="flex flex-col items-center gap-1 px-1.5 py-2">
      {railGroups.map((g) => {
        const { label, icon } = RAIL[g];
        const on = g === shownGroup;
        const cls = cn(
          "flex w-full flex-col items-center gap-1 rounded-md px-1 py-2 text-[11px] leading-tight transition-colors",
          on ? "bg-[#e2e2e5] font-semibold text-ink-900" : "text-ink-500 hover:bg-[#e9e9eb] hover:text-ink-900",
        );
        // Home has one page: the strip opens it directly
        if (g === "home") {
          return (
            <Link key={g} href={hrefFor("/dashboard")} aria-current={isDashboard ? "page" : undefined} className={cls}>
              <SetIcon name={icon} size={20} /><span>{label}</span>
            </Link>
          );
        }
        return (
          <button key={g} type="button" aria-pressed={on} onClick={() => setPickedGroup(g)} className={cls}>
            <SetIcon name={icon} size={20} /><span>{label}</span>
          </button>
        );
      })}
    </nav>
  );

  const panelList = (() => {
    const list = items.filter((i) => i.group === shownGroup);
    const opsHere = shownGroup === "campus" && !!opsHref;
    return (
      <nav aria-label={RAIL[shownGroup].label} className="flex flex-col gap-0.5 p-2">
        <div className="px-3 pb-2 pt-1 text-[14px] font-semibold text-ink-900">
          {shownGroup === "duties" ? t("navGroup.duties") : RAIL[shownGroup].label}
        </div>
        {university && (
          <Link href="/dashboard/university" aria-current={universityActive ? "page" : undefined}
            className={cn("mb-1 flex flex-col rounded-md border border-hair px-3 py-1.5 text-[13px]", universityActive ? "bg-[#e2e2e5]" : "hover:bg-[#e9e9eb]")}>
            <span className="font-semibold text-ink-900">{university.name}</span>
            {university.activeCampusName && <span className="text-[12px] text-ink-500">In: {university.activeCampusName} · switch</span>}
          </Link>
        )}
        {list.map((item) => {
          const active = isActive(item.href);
          const isTalk = item.labelKey === "nav.talk" && !!talkHref;
          return (
            <Link
              key={item.href + item.labelKey}
              href={isTalk ? talkHref! : hrefFor(item.href)}
              target={isTalk ? "_blank" : undefined}
              rel={isTalk ? "noopener" : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-1.5 text-[14px] transition-colors",
                active ? "bg-[#e2e2e5] font-medium text-ink-900" : "text-ink-700 hover:bg-[#e9e9eb] hover:text-ink-900",
              )}
            >
              <span className="min-w-0 flex-1">{item.labelKey === "nav.talk" && talkName ? talkName : t(item.labelKey)}</span>
              {item.labelKey === "nav.talk" && talkName && <TalkUnreadBadge />}
            </Link>
          );
        })}
        {opsHere && (
          <a href={opsHref!} title="Hostel, mess, transport, library, front desk, gate and stores: opens Eternity Operations"
            className="flex items-center rounded-md px-3 py-1.5 text-[14px] text-ink-700 transition-colors hover:bg-[#e9e9eb] hover:text-ink-900">
            Operations
          </a>
        )}
      </nav>
    );
  })();

  const brandHeader = (
    <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-hair px-4">
      <SchoolEmblem size={32} logo={bLogo} monogram={bMono} name={bName} />
      <div className="leading-tight">
        <div className="text-[13px] font-bold text-ink-900">{bName}</div>
        {bPlace && <div className="text-[11px] text-muted">{bPlace}</div>}
      </div>
    </div>
  );

  const initials = name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  // Everyone's name, role and sign-out sit at the foot of the side menu, on
  // every page — the same place in the desktop rail and the phone drawer —
  // with the CampusTwin credit just above.
  const personCard = (
    <div className="border-t border-hair p-3">
      <div className="mb-2 block text-center text-[11px] text-ink-500">
        Powered by <span className="font-semibold text-ink-700">CampusTwin</span>
      </div>
      {institutions.length > 1 && (
        <details className="mb-2 rounded-md border border-hair">
          <summary className="cursor-pointer list-none px-3 py-2 text-[13px] text-ink-700 hover:bg-panel">Switch institution ({institutions.length})</summary>
          <ul className="border-t border-hair py-1">
            {institutions.map((i) => (
              <li key={`${i.slug}-${i.role}`}>
                <a href={`https://${i.slug}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/dashboard`} aria-current={i.current ? "true" : undefined}
                  className={cn("block px-3 py-1.5 text-[13px] hover:bg-panel", i.current ? "font-semibold text-ink-900" : "text-[#0F6CBD]")}>
                  {i.name}<span className="block text-[11px] font-normal text-ink-500">{i.role === "staff" ? "Staff" : i.role === "guardian" ? "Parent" : "Student"}{i.current ? " · here now" : ""}</span>
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      {switchView && (
        <form action={switchViewAction.bind(null, switchView)} className="mb-2">
          <button type="submit" className="w-full rounded-md border border-hair px-3 py-2 text-left text-[13px] text-[#0F6CBD] hover:bg-panel">
            {switchView === "guardian" ? "Switch to parent view" : "Switch to staff view"}
            
          </button>
        </form>
      )}
      <button
        onClick={() => { setOpen(false); setMenuOpen(true); }}
        aria-haspopup="dialog"
        className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-panel"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hair bg-panel text-[13px] font-semibold text-ink-900">{initials}</span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block break-words text-[14px] font-semibold text-ink-900">{name}</span>
          <span className="block truncate text-[12px] text-ink-500">{roleLabel}</span>
        </span>
        <span className="flex flex-col items-center gap-[3px] text-ink-700" aria-hidden>
          <span className="h-1 w-1 rounded-full bg-current" /><span className="h-1 w-1 rounded-full bg-current" /><span className="h-1 w-1 rounded-full bg-current" />
        </span>
      </button>
    </div>
  );

  return (
    <NavProgress>
    <div className={cn("min-h-dvh bg-white lg:grid",
      railMode ? (collapsed ? "lg:grid-cols-[72px_1fr]" : "lg:grid-cols-[72px_224px_1fr]") : (collapsed ? "lg:grid-cols-[1fr]" : "lg:grid-cols-[264px_1fr]"))}>
      {railMode && (
        <>
          {/* Desktop icon strip: the areas */}
          <aside className="sticky top-0 hidden h-dvh flex-col border-r border-hair bg-[#f3f3f4] lg:flex">
            <div className="flex h-16 shrink-0 items-center justify-center border-b border-hair">
              <SchoolEmblem size={32} logo={bLogo} monogram={bMono} name={bName} />
            </div>
            <div className="flex-1 overflow-y-auto">{rail}</div>
            <button type="button" onClick={toggleCollapsed} aria-label={collapsed ? "Show panel" : "Hide panel"} title={collapsed ? "Show panel" : "Hide panel"}
              className="flex h-11 shrink-0 items-center justify-center border-t border-hair text-[18px] text-ink-500 hover:bg-[#e9e9eb] hover:text-ink-900">
              {collapsed ? "»" : "«"}
            </button>
          </aside>
          {/* Desktop panel: the pages of the chosen area */}
          <aside className={cn("sticky top-0 hidden h-dvh flex-col overflow-hidden border-r border-hair bg-[#f8f8f9]", !collapsed && "lg:flex")}>
            {brandHeader}
            <div className="flex-1 overflow-y-auto">{panelList}</div>
            {personCard}
          </aside>
        </>
      )}
      {/* Desktop side menu — attached to the left edge, full height */}
      <aside className={cn("sticky top-0 hidden h-dvh flex-col overflow-hidden border-r border-hair bg-surface", !collapsed && !railMode && "lg:flex")}>
        {brandHeader}
        <div className="flex-1 overflow-y-auto">
          {navList}
        </div>
        {personCard}
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink-900/30" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-72 flex-col bg-surface shadow-[var(--shadow-pop)]">
            <div className="flex h-16 items-center justify-between border-b border-hair px-4">
              <div className="flex items-center gap-2.5">
                <SchoolEmblem size={32} logo={bLogo} monogram={bMono} name={bName} />
                <span className="text-[13px] font-bold text-ink-900">{bName}</span>
              </div>
              <button type="button" aria-label="Close menu" onClick={() => setOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-sm text-ink-700 hover:bg-panel">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {navList}
            </div>
            {personCard}
          </aside>
        </div>
      )}

      <SignOutModal
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        promptLabel={t("dashboard.logoutPrompt")}
        confirmLabel={t("dashboard.confirmSignOut")}
        cancelLabel={t("dashboard.cancel")}
      />

      <div className="flex min-w-0 flex-col">
        {/* Top bar: menu button, student search for staff, a parent's language picker. */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-hair bg-white px-3 sm:px-4">
          <button aria-label="Menu" onClick={() => setOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-ink-700 hover:bg-panel lg:hidden">
            <HamburgerIcon />
          </button>
          <button aria-label={collapsed ? "Show menu" : "Hide menu"} title={collapsed ? "Show menu" : "Hide menu"} onClick={toggleCollapsed}
            className={cn("hidden rounded-sm p-1.5 text-ink-700 hover:bg-panel", !railMode && "lg:block")}>
            <HamburgerIcon />
          </button>
          <div className={cn((!collapsed || railMode) && "lg:hidden")}>
            <SchoolEmblem size={28} logo={bLogo} monogram={bMono} name={bName} />
          </div>
          {role !== "transport" && (
            <SearchBox placeholder={t(isStaffRole ? "x.searchEverything" : "x.searchFamily")} />
          )}
          <div className="ml-auto flex items-center gap-2">
            {role === "guardian" && isDashboard && <LocaleSwitcher />}
            {role !== "student" && role !== "guardian" && role !== "transport" && <ProductSwitcher />}
            <Link href="/dashboard/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} title="Notifications"
              className="relative flex h-11 w-11 items-center justify-center rounded-sm text-ink-700 hover:bg-panel lg:h-auto lg:w-auto lg:p-1.5">
              <BellIcon />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-down px-1 text-center text-[10px] font-semibold leading-4 text-white">{unread > 99 ? "99+" : unread}</span>
              )}
            </Link>
          </div>
        </header>

        {/* Each section is its own block on the page — no shared wrapper. */}
        <main data-phonebar={barItems.length > 0 ? "" : undefined} className={cn("w-full flex-1 p-3 lg:px-5 lg:py-4", barItems.length > 0 && "pb-[calc(68px+env(safe-area-inset-bottom))] lg:pb-4")}>
          {role === "guardian" && <Suspense fallback={null}><ChildFromUrl /></Suspense>}
          {children}
        </main>

        {/* Phones: Home, three daily pages and Menu, one tap away at the bottom (src/lib/phone-bar.ts) */}
        {barItems.length > 0 && (
          <nav aria-label="Quick pages" className="fixed inset-x-0 bottom-0 z-30 border-t border-hair bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
            <ul className="grid h-14 grid-cols-5">
              {[{ href: "/dashboard", labelKey: "nav.dashboard", icon: DashboardIcon }, ...barItems].map((item) => {
                const active = item.href === "/dashboard" ? isDashboard : isActive(item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href} className="min-w-0">
                    <Link href={hrefFor(item.href)} aria-current={active ? "page" : undefined}
                      className={cn("flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight", active ? "font-semibold text-[#0F6CBD]" : "text-ink-700")}>
                      <Icon size={22} active={active} />
                      <span className="block max-w-full truncate">{t(item.labelKey)}</span>
                    </Link>
                  </li>
                );
              })}
              <li className="min-w-0">
                <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
                  className="flex h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight text-ink-700">
                  <HamburgerIcon />
                  <span>Menu</span>
                </button>
              </li>
            </ul>
          </nav>
        )}
      </div>
    </div>
    </NavProgress>
  );
}
