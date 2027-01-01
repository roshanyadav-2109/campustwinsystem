"use client";
// The CampusTwin shell (design approved 24 Dec 2026). Styles: src/ui/shell.css, every class sh-.
// Computers: a black top bar, a black icon bar with the sections, and a white second menu with names only: the pages
// of the section chosen in the black bar, in their groups (src/lib/shell-menu.ts arranges them; what is in the
// menu is decided by the registry and menu-trim, never here). Up to seven pages stand in the black bar, no second menu.
// Phones: drawer and bottom bar.
//
// A page that needs the whole width (marks entry, a register) renders <FullWidth /> from src/ui/full-width.tsx and the
// second menu is left out while that page is on screen. It works on the first paint, without a script. Such a page draws
// the small round arrow back beside its own title, because the menu no longer says where you are.
import "@/ui/shell.css";
import { TalkUnreadBadge } from "@/components/talk/unread-badge";
import { Bell } from "@/components/notifications/bell";
import { useLive } from "@/lib/live";
import { createClient } from "@/lib/supabase/client";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { setPdfSchool } from "@/lib/pdf";
import Link from "@/components/ui/hover-link";
import { usePathname, useSearchParams } from "next/navigation";
import { SearchBox } from "@/components/search-box";
import { TableTools } from "@/ui/table-tools";
import { PhoneTables } from "@/phone/tables";
import { CallDock, OPEN_CALL } from "@/components/call/call-dock";
import type { CallFor } from "@/components/call/use-call";
import { SearchContext } from "@/components/search-context";
import { buildIndex } from "@/lib/search/catalogue";
import { NavProgress } from "@/components/nav-progress";
import { cn } from "@/lib/utils";
import { switchView as switchViewAction } from "@/app/dashboard/switch-view-action";
import { navFor, type NavRole } from "@/lib/nav";
import { type NavGroup } from "@/core/routes";
import type { MenuTrim } from "@/lib/nav";
import { shellMenu, type SectionId } from "@/lib/shell-menu";
import type { Edition } from "@/core/edition";
import { useT } from "@/i18n/provider";
import { SCHOOL } from "@/lib/school";
import { type IconName } from "@/ui/icon";
import { Face } from "@/ui/parts";
import { SignOutModal } from "@/components/dashboards/profile-menu";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ProductSwitcher } from "@/components/product-switcher";
import { BgSwitch } from "@/components/bg-switch";
import { phoneBarHrefs } from "@/lib/phone-bar";
import { useChosenChild, setChosenChild, withChild, CHILD_KEY } from "@/lib/chosen-child";
import { CrumbProvider, type CrumbLink } from "@/ui/breadcrumbs";
import { MenuGroup } from "@/components/menu-group";
import { PhoneTitle, SHORT } from "@/phone/title";
import { PhoneMenu, type PhonePage, type PhoneSection } from "@/phone/menu";
import { OperationsGate } from "@/components/operations/going";
import { ShellIcon, pageIcon, type ShellIconName } from "@/ui/shell-icons";
import { useDrop } from "@/ui/use-drop";
import { Theme } from "@astryxdesign/core/theme";
import { themes, defaultThemeSlug } from "@/astryx-themes";
import dynamic from "next/dynamic";
import type { TwinCtx } from "@/components/twin-demo/scenarios";

// loaded only where the server passes `twin`
const TwinDemo = dynamic(() => import("@/components/twin-demo/twin-demo").then((m) => m.TwinDemo), { ssr: false });

// Areas of the menu on phones (drawer and bottom bar).
const AREA: Record<NavGroup, { label: string; icon: IconName }> = {
  home: { label: "Home", icon: "home" },
  academics: { label: "Academics", icon: "classes" },
  students: { label: "Students", icon: "students" },
  fees: { label: "Fees", icon: "fees" },
  campus: { label: "Campus", icon: "campuses" },
  staff: { label: "Staff", icon: "staff" },
  duties: { label: "Duties", icon: "briefcase" },
  settings: { label: "Settings", icon: "settings" },
};

// The sections of the black bar on a computer.
const SECTION_ICON: Record<SectionId, ShellIconName> = {
  home: "house", academics: "chalkboard", exams: "exam", records: "graduation-cap", students: "users", fees: "receipt",
  campus: "buildings", staff: "chalkboard-teacher", duties: "identification-card", settings: "gear",
};
const sectionIcon = (id: SectionId, role: NavRole): ShellIconName =>
  id === "students" && role === "student" ? "user" : id === "students" && role === "guardian" ? "student" : SECTION_ICON[id];

// Small glyphs drawn to the same spec as the Figma set: 20 grid, 1.5 stroke, square caps, mitred joins.
function Glyph({ d, size = 20 }: { d: string[]; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter" aria-hidden>
      {d.map((p) => <path key={p} d={p} />)}
    </svg>
  );
}
const MENU = ["M3 5.5H17M3 10H17M3 14.5H17"];

// A parent who opens a page for one child keeps that child for the next pages.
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

// design-time School / College preview
const frameSub = (cb: () => void) => { window.addEventListener("ct-frame", cb); window.addEventListener("storage", cb); return () => { window.removeEventListener("ct-frame", cb); window.removeEventListener("storage", cb); }; };
const setKindCookie = (k: "school" | "college") => { document.cookie = `ct-design-kind=${k}; path=/; max-age=31536000; samesite=lax`; window.dispatchEvent(new Event("ct-frame")); };

// The institution's mark: its logo, or its monogram.
function Mark({ logo, mono, name, size, onInk, bare }: { logo?: string; mono?: string; name: string; size: number; onInk?: boolean; bare?: boolean }) {
  const letters = mono || name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  // bare: straight on the black rail, no tile (owner, 5 Dec); the monogram is plain white letters
  if (bare) return logo
    // eslint-disable-next-line @next/next/no-img-element -- institution logo, fixed size
    ? <img src={logo} alt="" width={size} height={size} className="shrink-0 object-contain" style={{ width: size, height: size }} />
    : <span aria-hidden className="flex shrink-0 items-center justify-center font-bold text-white" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>{letters}</span>;
  return logo
    // eslint-disable-next-line @next/next/no-img-element -- institution logo, fixed size
    ? <img src={logo} alt="" width={size} height={size} className="shrink-0 rounded-[8px] border border-[var(--ct-line)] bg-white object-contain p-0.5" style={{ width: size, height: size }} />
    : <span aria-hidden className={cn("flex shrink-0 items-center justify-center rounded-[8px] font-bold", onInk ? "bg-white text-[var(--ct-ink)]" : "border border-[var(--ct-line)] bg-white text-[var(--ct-ink)]")}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>{letters}</span>;
}

// "Harsh" for Harsh Vardhan Singh; short names and names with a title stay whole ("Ms. Rao", "Exam cell").
function shortName(name: string) {
  const w = name.trim().split(/\s+/);
  return w.length <= 2 && name.length <= 16 ? name : /\.$/.test(w[0]) && w[1] ? `${w[0]} ${w[1]}` : w[0];
}

const institutionHref = (slug: string) => `https://${slug}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/dashboard`;

const NO_PAGES: Record<string, string> = {};

export function AppShell({
  name,
  gender = null,
  photo = null,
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
  away = [],
  opsPages = NO_PAGES,
  slug = null,
  twin = null,
  call = null,
  children,
}: {
  name: string;
  /** For the default picture when there is no photo. */
  gender?: string | null;
  photo?: string | null;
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
  /** Pages that open Operations for this person: a section whose main page is one of them opens Operations itself. */
  away?: string[];
  opsPages?: Record<string, string>;
  slug?: string | null;
  /** Twin Agent, where the server allows it (our test institutions; the demo also has Twin AI). */
  twin?: TwinCtx | null;
  /** The voice call is on for this person (1175): who is calling, and whether this is a phone. */
  call?: (CallFor & { phone: boolean; live?: boolean }) | null;
  children: React.ReactNode;
}) {
  // design-time School / College preview for the student home: a cookie the server reads, then a refresh
  const kind = useSyncExternalStore(frameSub, () => (typeof document !== "undefined" && document.cookie.includes("ct-design-kind=college") ? "college" : "school"), () => "school" as const);
  const pickKind = (k: "school" | "college") => { setKindCookie(k); window.location.reload(); };
  const bName = brand?.name || SCHOOL.name;
  const bPlace = brand?.place ?? SCHOOL.place;
  // Every PDF download uses this institution's name on its letterhead.
  useEffect(() => { setPdfSchool(bPlace && !bName.toLowerCase().includes(bPlace.toLowerCase()) ? `${bName}, ${bPlace}` : bName); }, [bName, bPlace]);
  const bLogo = brand?.logo ?? undefined;
  const bMono = brand?.monogram ?? undefined;
  const t = useT();
  const pathname = usePathname();
  // The bell: the count the page came with; when a notification arrives (or is read on another tab) the live one, until the
  // next page brings a fresh count.
  const [liveUnread, setLiveUnread] = useState<{ base: number; n: number } | null>(null);
  useLive(["notif"], () => {
    void createClient().rpc("my_unread_notifications" as never).then(({ data }) => {
      if (typeof data === "number") setLiveUnread({ base: unread, n: data });
    });
  });
  const unreadNow = liveUnread && liveUnread.base === unread ? liveUnread.n : unread;
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // a student or parent's updates (notices, calendar, forms, contacts) live under Home, so each area holds its own
  // pages and nothing is listed twice (owner, 6 Dec: proper split, don't mix)
  const HOME_PAGES = new Set(["/dashboard/announcements", "/dashboard/calendar", "/dashboard/forms", "/dashboard/contacts"]);
  const items = navFor(role, modules, edition, types, trim).map((i) => (role === "student" || role === "guardian") && HOME_PAGES.has(i.href) ? { ...i, group: "home" as typeof i.group } : i);
  // a parent's chosen child follows them: links to pages that read ?child= carry it
  const chosen = useChosenChild();
  const child = role === "guardian" ? chosen : null;
  const hrefFor = (href: string) => withChild(href, child);
  // phones: Home, the role's three daily pages and Menu at the bottom of the screen
  const barItems = role === "transport" ? [] : phoneBarHrefs(role, edition, items.map((i) => i.href))
    .map((h) => items.find((i) => i.href === h)!).filter(Boolean);
  const isStaffRole = role === "principal" || role === "office" || role === "class_teacher" || role === "subject_teacher";
  const isDashboard = pathname === "/dashboard";

  // Longest matching address wins, so /transport/riders lights up its own entry.
  const matches = (href: string) => href === "/dashboard" ? isDashboard : pathname === href || pathname.startsWith(`${href}/`);
  const activeHref = items.map((i) => i.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === activeHref;
  const universityActive = pathname === "/dashboard/university" || pathname.startsWith("/dashboard/university/");

  // computers: the same items in sections (src/lib/shell-menu.ts)
  const menu = shellMenu(items, { role, edition, types, talkOutside: !!talkHref, ops: !!opsHref });
  const activeSection = menu.sections.find((x) => x.items.some((i) => i.href === activeHref))?.id;
  // a pressed section shows its pages at once, before its first page has loaded
  const [picked, setPicked] = useState<{ from: string; id: SectionId } | null>(null);
  if (picked && picked.from !== pathname) setPicked(null); // arrived: the open page decides again
  const shownId: SectionId = picked?.id ?? activeSection ?? "home";
  const shown = menu.sections.find((x) => x.id === shownId) ?? menu.sections[0];

  const label = (labelKey: string) => (labelKey === "nav.talk" && talkName ? talkName : t(labelKey));
  // a student or parent's "students" area is their own record: call it Profile (owner, 5 Dec: "Students" read as staff)
  const own = role === "student" || role === "guardian";
  const pageName = (item: (typeof items)[number]) => (item.href === "/dashboard" ? "Overview" : label(item.labelKey));
  // the second menu is as wide as the longest name anywhere in this person's menu needs, so it never changes between sections
  const menuWidth = Math.min(264, Math.max(200, 48 + Math.ceil(7.2 * Math.max(0, ...menu.pages.map((i) => pageName(i).length)))));
  const areaName = (g: NavGroup) => (g === "duties" ? t("navGroup.duties") : g === "students" && own ? "Profile" : AREA[g].label);
  // the top search: this person's own menu and the jobs they can do (src/lib/search/catalogue.ts)
  const searchIndex = {
    role,
    href: hrefFor,
    entries: buildIndex({ role, types, modules, edition, hidden: trim?.hide ?? [], opsHref }, items.map((i) => ({
      href: i.href, title: i.href === "/dashboard" ? "Overview" : label(i.labelKey), section: areaName(i.group),
      external: i.labelKey === "nav.talk" ? talkHref : null,
    }))),
  };
  // The way back on a phone, from the menu: Home › Area › Page (the area's own first page is not repeated).
  const activeItem = items.find((i) => i.href === activeHref);
  const trail: CrumbLink[] = !activeItem || activeItem.href === "/dashboard" ? [] : (() => {
    const first = items.find((i) => i.group === activeItem.group)!;
    const out: CrumbLink[] = [{ href: hrefFor("/dashboard"), label: "Home" }, { href: hrefFor(first.href), label: areaName(activeItem.group) }];
    if (activeItem.href !== first.href) out.push({ href: hrefFor(activeItem.href), label: label(activeItem.labelKey) });
    return out;
  })();
  const universityLink = university ? (
    <Link href="/dashboard/university" aria-current={universityActive ? "page" : undefined}
      className={cn("mb-2 block rounded-[var(--ct-r)] border border-[var(--ct-line)] px-3 py-2", universityActive ? "bg-[var(--ct-paper-on)]" : "bg-[var(--ct-page)] hover:bg-[var(--ct-paper-hover)]")}>
      <span className="block text-[13px] font-semibold">{university.name}</span>
      {university.activeCampusName && <span className="block text-[12px] text-[var(--ct-muted)]">In {university.activeCampusName} switch</span>}
    </Link>
  ) : null;

  // One name in the second menu, or one page in the black bar.
  const pageLink = (item: (typeof items)[number], inBar = false) => (
    <Link key={item.href + item.labelKey} href={hrefFor(item.href)} aria-current={isActive(item.href) ? "page" : undefined}
      target={item.labelKey === "nav.talk" ? "_blank" : undefined}>
      {inBar && <ShellIcon name={pageIcon(item.href)} />}
      {inBar ? <span className={/\S{12}/.test(pageName(item)) ? "sh-long" : undefined}>{pageName(item)}</span> : pageName(item)}
    </Link>
  );
  // the phone menu: the same sections as the black bar, opened by their arrows
  const phonePage = (i: (typeof items)[number]): PhonePage => ({ key: i.href + i.labelKey, name: pageName(i), href: hrefFor(i.href), on: isActive(i.href) });
  const phoneSections: PhoneSection[] = menu.few
    ? [...menu.pages.map((i) => ({ id: i.href, name: pageName(i), icon: pageIcon(i.href), pages: [phonePage(i)] })), ...(opsHref ? [{ id: "ops", name: "Operations", icon: "buildings" as const, pages: [{ key: "ops", name: "Operations", href: opsHref }] }] : [])]
    : menu.sections.map((x) => ({ id: x.id, name: x.label, icon: sectionIcon(x.id, role), pages: [...x.groups.flatMap((g) => g.items.map(phonePage)), ...(x.id === "campus" && opsHref ? [{ key: "ops", name: "Operations", href: opsHref }] : [])] }));
  if (menu.talk) phoneSections.push({ id: "talk", name: "TALK", icon: "chat-text", pages: [{ key: "talk", name: "TALK", href: talkHref!, out: true, badge: <TalkUnreadBadge /> }] });

  // the foot of the phone menu: the person, and what is theirs
  const person = (
    <details className="pm-me">
      <summary><Face name={name} photo={photo} gender={gender} size={40} still /><span><b>{name}</b><small>{roleLabel}</small></span><ShellIcon name="caret-down" size={18} className="pm-arrow" /></summary>
      <div>
        {own && items.some((i) => i.href === "/dashboard/details") && <Link href={hrefFor("/dashboard/details")} onClick={() => setOpen(false)} className="pm-page">{label("nav.details")}</Link>}
        {institutions.length > 1 && institutions.filter((i) => !i.current).map((i) => <a key={`${i.slug}-${i.role}`} href={institutionHref(i.slug)} className="pm-page">Go to {i.name}</a>)}
        {switchView && <form action={switchViewAction.bind(null, switchView)}><button type="submit" className="pm-page">{switchView === "guardian" ? "Switch to parent view" : "Switch to staff view"}</button></form>}
        {role === "guardian" && <div className="pm-page"><LocaleSwitcher /></div>}
        <a href="/pin/set" className="pm-page">Set up or change PIN</a>
        <a href="/devices" className="pm-page">My devices</a>
        <button type="button" className="pm-page" aria-haspopup="dialog" onClick={() => { setOpen(false); setMenuOpen(true); }}>{t("common.signOut")}</button>
      </div>
    </details>
  );

  // Top bar, left: where you are. A university's own admins open its campuses here, people of several institutions switch here.
  const place = university ? (bName.includes(university.name) ? bName : `${university.name}, ${bName}`) : bPlace && !bName.includes(bPlace) ? `${bName}, ${bPlace}` : bName;
  const uniDrop = useDrop();
  const meDrop = useDrop();
  const canDetails = own && items.some((i) => i.href === "/dashboard/details");

  return (
    <NavProgress>
    <CrumbProvider>
    <Theme theme={themes[defaultThemeSlug]}>
    <SearchContext.Provider value={searchIndex}>
    <div className="ct sh min-h-dvh bg-[var(--ct-page)]" data-few={menu.few ? "" : undefined} style={{ "--sh-menu": `${menuWidth}px` } as React.CSSProperties}>
      <a href="#main" className="sh-skip">Skip to content</a>
      {opsHref && <OperationsGate slug={slug} pages={opsPages} />}
      <aside className="sh-rail hidden">
        <div className="sh-logo"><Mark logo={bLogo} mono={bMono} name={bName} size={36} bare /></div>
        <nav aria-label={menu.few ? "Pages" : "Sections"}>
          {menu.few ? menu.pages.map((i) => pageLink(i, true)) : menu.sections.map((x) => {
            const on = x.id === shown?.id;
            const inner = <><ShellIcon name={sectionIcon(x.id, role)} /><span>{x.label}</span></>;
            const pick = () => setPicked({ from: pathname, id: x.id });
            return x.first
              ? <Link key={x.id} href={opsHref && away.includes(x.first.href) ? opsHref : hrefFor(x.first.href)} onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) pick(); }} aria-current={on ? "true" : undefined}>{inner}</Link>
              : <button key={x.id} type="button" onClick={pick} aria-current={on ? "true" : undefined}>{inner}</button>;
          })}
          {menu.few && opsHref && <Link href={opsHref}><ShellIcon name="buildings" /><span>Operations</span></Link>}
          {/* TALK last, only where this person has it, on its own address in a new page */}
          {menu.talk && (
            <Link href={talkHref!} target="_blank" rel="noopener" className="sh-talk" title={talkName ?? undefined}>
              <ShellIcon name="chat-text" />
              <span className="sh-out">TALK<ShellIcon name="arrow-square-out" size={11} className="sh-out-i" /></span>
              <span className="sr-only">, opens in a new page</span>
              <TalkUnreadBadge />
            </Link>
          )}
        </nav>
        {/* the person at the foot of the black bar, a square picture (owner, 25 Dec 2026) */}
          {/* the person: details, the other view, language, sign out */}
          <details ref={meDrop} className="sh-me sh-me-rail">
            <summary aria-label={`${name}, ${roleLabel}`} title={name}><Face name={name} photo={photo} gender={gender} size={40} still /></summary>
            <div className="sh-drop">
              <div className="sh-who"><Face name={name} photo={photo} gender={gender} size={32} /><span className="min-w-0"><b>{name}</b><small>{roleLabel}</small></span></div>
              {canDetails && <Link href={hrefFor("/dashboard/details")} className="sh-row"><ShellIcon name="user" size={18} />{label("nav.details")}</Link>}
              {switchView && (
                <form action={switchViewAction.bind(null, switchView)}>
                  <button type="submit" className="sh-row"><ShellIcon name="users" size={18} />{switchView === "guardian" ? "Switch to parent view" : "Switch to staff view"}</button>
                </form>
              )}
              {role === "guardian" && <div className="sh-set"><LocaleSwitcher /></div>}
              {/* page background trial (owner, 16 Dec): remove once one is picked */}
              {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && <BgSwitch className="sh-set" />}
              <a href="/pin/set" className="sh-row"><ShellIcon name="identification-card" size={18} />Set up or change PIN</a>
              <a href="/devices" className="sh-row"><ShellIcon name="phone" size={18} />My devices</a>
              <button type="button" className="sh-row" aria-haspopup="dialog" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setMenuOpen(true); }}><ShellIcon name="sign-out" size={18} />{t("common.signOut")}</button>
            </div>
          </details>
      </aside>

      {!menu.few && shown && (
        <aside className="sh-menu hidden">
          <nav aria-label="Pages">
            {shown.groups.map((g) => <MenuGroup key={`${shown.id}/${g.name}`} id={`${shown.id}/${g.name}`} name={g.name}>{g.items.map((i) => pageLink(i))}</MenuGroup>)}
            {shown.id === "campus" && opsHref && (
              <div><Link href={opsHref} title="Hostel, mess, transport, library, front desk, gate and stores: opens Eternity Operations">Operations</Link></div>
            )}
          </nav>
          {/* the product's name at the foot of the second menu (owner, 25 Dec 2026) */}
          <div className="sh-brand"><img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" width={112} height={20} /><small>A product of Eternity Inc</small></div>
        </aside>
      )}

      {open && (
        <PhoneMenu onClose={() => setOpen(false)} start={menu.few ? undefined : activeSection} sections={phoneSections} top={universityLink} foot={person}
          head={<><Mark logo={bLogo} mono={bMono} name={bName} size={36} /><b>{bName}</b></>} />
      )}

      <SignOutModal open={menuOpen} onClose={() => setMenuOpen(false)}
        promptLabel={t("dashboard.logoutPrompt")} confirmLabel={t("dashboard.confirmSignOut")} cancelLabel={t("dashboard.cancel")} />

      <header className="sh-top sticky top-0 z-30 flex h-14 items-center gap-3 bg-[var(--ct-canvas)] px-3 sm:px-6">
        <div className="sh-uni hidden">
          {university || institutions.length > 1 ? (
            <details ref={uniDrop}>
              <summary title={place}><span>{place}</span><ShellIcon name="caret-down" size={12} /></summary>
              <div className="sh-drop">
                {university && <Link href="/dashboard/university" className="sh-row" aria-current={universityActive ? "page" : undefined}>All campuses<small>Switch campus</small></Link>}
                {institutions.length > 1 && <h2>Your institutions</h2>}
                {institutions.length > 1 && institutions.map((i) => (
                  <a key={`${i.slug}-${i.role}`} href={institutionHref(i.slug)} className="sh-row" aria-current={i.current ? "true" : undefined}>
                    <span>{i.name}</span><small>{i.role === "staff" ? "Staff" : i.role === "guardian" ? "Parent" : "Student"}</small>
                  </a>
                ))}
              </div>
            </details>
          ) : <span title={place}>{place}</span>}
        </div>
        <button aria-label="Menu" onClick={() => setOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center lg:hidden"><Glyph d={MENU} /></button>
        {role !== "transport" && <SearchBox placeholder={t(isStaffRole ? "x.searchEverything" : "x.searchFamily")} who={`${role}:${name}`} />}
        {role === "transport" && <span className="hidden lg:block" />}
        <div className="sh-right ml-auto flex items-center gap-1">
          {/* design-time only (not on the live site) */}
          {process.env.NODE_ENV !== "production" && role === "student" && isDashboard && (
            <span className="ct-frame-switch mr-2 hidden lg:inline-flex" role="group" aria-label="Institution kind (design preview)">
              {(["school", "college"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => pickKind(k)}>{k === "school" ? "School" : "College"}</button>
              ))}
            </span>
          )}
          {role !== "student" && role !== "guardian" && role !== "transport" && <ProductSwitcher />}
          {call && <button type="button" onClick={() => dispatchEvent(new Event(OPEN_CALL))} aria-label="Call" title="Call" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px]"><ShellIcon name="phone" size={22} /></button>}
          {/* Twin AI and Twin Agent at the top right (owner, 25 Dec 2026) */}
          {twin && <TwinDemo ctx={twin} pages={items.filter((i) => i.labelKey !== "nav.talk").map((i) => ({ href: i.href, label: pageName(i) }))} variant="top" />}
          <Suspense><Bell unread={unreadNow} onRead={() => setLiveUnread({ base: unread, n: 0 })} /></Suspense>
        </div>
      </header>

      <div className="sh-col ct-frame-col flex min-w-0 flex-col bg-[var(--ct-canvas)]">

        <main id="main" tabIndex={-1} data-phonebar={barItems.length > 0 ? "" : undefined}
          className={cn("sh-main ct-frame-main w-full flex-1 px-4 py-4", barItems.length > 0 && "pb-[calc(92px+env(safe-area-inset-bottom))]")}>
          {role === "guardian" && <Suspense fallback={null}><ChildFromUrl /></Suspense>}
          <PhoneTitle trail={trail} name={activeItem && !isDashboard ? pageName(activeItem) : null} home={isDashboard || pathname === "/dashboard/exam-cell" || pathname === "/dashboard/university"} top={pathname === "/dashboard/exam-cell" || barItems.some((i) => i.href === pathname)} />
          <TableTools />
          <PhoneTables />
          {children}
        </main>

        {barItems.length > 0 && (
          <nav aria-label="Quick pages" className="sh-quick lg:hidden">
            <ul>
              {[{ href: "/dashboard", labelKey: "nav.dashboard", group: "home" as NavGroup }, ...barItems].map((item) => {
                const on = item.href === "/dashboard" ? isDashboard : isActive(item.href);
                return (
                  <li key={item.href} className="min-w-0">
                    <Link href={hrefFor(item.href)} aria-current={on ? "page" : undefined}>
                      <ShellIcon name={pageIcon(item.href)} size={22} />
                      <span>{item.href === "/dashboard" ? "Home" : SHORT[item.href] ?? t(item.labelKey)}</span>
                    </Link>
                  </li>
                );
              })}
              <li className="min-w-0">
                <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
                  <Glyph d={MENU} size={22} /><span>Menu</span>
                </button>
              </li>
            </ul>
          </nav>
        )}
      </div>
      {call && <CallDock {...call} />}
    </div>
    </SearchContext.Provider>
    </Theme>
    </CrumbProvider>
    </NavProgress>
  );
}
