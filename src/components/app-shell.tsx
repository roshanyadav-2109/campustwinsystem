"use client";
// The CampusTwin shell, rebuilt on the new foundation (src/ui/ct.css). Nothing here uses the old
// shell styles. Desktop: charcoal icon strip + warm paper panel for office, principal and
// management; one paper menu for everyone else. Phones: drawer + bottom bar (own design later).
import { TalkUnreadBadge } from "@/components/talk/unread-badge";
import { useLive } from "@/lib/live";
import { createClient } from "@/lib/supabase/client";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { setPdfSchool } from "@/lib/pdf";
import Link from "@/components/ui/hover-link";
import { usePathname, useSearchParams } from "next/navigation";
import { SearchBox } from "@/components/search-box";
import { NavProgress } from "@/components/nav-progress";
import { cn } from "@/lib/utils";
import { switchView as switchViewAction } from "@/app/dashboard/switch-view-action";
import { navFor, type NavRole } from "@/lib/nav";
import { NAV_GROUPS, type NavGroup } from "@/core/routes";
import type { MenuTrim } from "@/lib/nav";
import type { Edition } from "@/core/edition";
import { useT } from "@/i18n/provider";
import { SCHOOL } from "@/lib/school";
import { Icon as SetIcon, type IconName } from "@/components/console/icons";
import { Face } from "@/ui/parts";
import { SignOutModal } from "@/components/dashboards/profile-menu";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ProductSwitcher } from "@/components/product-switcher";
import { BgSwitch } from "@/components/bg-switch";
import { phoneBarHrefs } from "@/lib/phone-bar";
import { useChosenChild, setChosenChild, withChild, CHILD_KEY } from "@/lib/chosen-child";
import { Breadcrumbs, CrumbProvider, type CrumbLink } from "@/ui/breadcrumbs";
import { Theme } from "@astryxdesign/core/theme";
import { themes, defaultThemeSlug } from "@/astryx-themes";
import dynamic from "next/dynamic";
import type { TwinCtx } from "@/components/twin-demo/scenarios";

// investor demo only: on a live build the flag is "" so this import is never made
const TwinDemo = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? dynamic(() => import("@/components/twin-demo/twin-demo").then((m) => m.TwinDemo), { ssr: false }) : null;

// Areas of the strip. Icons: the Figma-drawn Eternity set, never an icon library.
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
const STRIP_ROLES: NavRole[] = ["office", "principal", "management", "class_teacher", "subject_teacher", "student"]; // owner, 4 Dec: teachers get the icon bar too

// Small glyphs drawn to the same spec as the Figma set: 20 grid, 1.5 stroke, square caps, mitred joins.
function Glyph({ d, size = 20 }: { d: string[]; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter" aria-hidden>
      {d.map((p) => <path key={p} d={p} />)}
    </svg>
  );
}
const BELL = ["M5 14V8.5C5 5.74 7.24 3.5 10 3.5C12.76 3.5 15 5.74 15 8.5V14L16.5 15.5H3.5L5 14Z", "M8 17.25H12"];
const MENU = ["M3 5.5H17M3 10H17M3 14.5H17"];
const CLOSE = ["M5 5L15 15M15 5L5 15"];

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

// design-time frame colour, kept in this browser's storage
const frameSub = (cb: () => void) => { window.addEventListener("ct-frame", cb); window.addEventListener("storage", cb); return () => { window.removeEventListener("ct-frame", cb); window.removeEventListener("storage", cb); }; };
const setKindCookie = (k: "school" | "college") => { document.cookie = `ct-design-kind=${k}; path=/; max-age=31536000; samesite=lax`; window.dispatchEvent(new Event("ct-frame")); };
const frameNow = (): "black" | "grey" => { try { return localStorage.getItem("ct-frame") === "grey" ? "grey" : "black"; } catch { return "black"; } };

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

// Sub-headings inside an area, as Semrush's panel ("Site Performance", "Competitive Analysis"). Display only:
// the route registry keeps the area; pages not listed here sit at the top with no heading.
const SUB: Record<string, string> = {
  "/dashboard/attendance": "Classroom", "/dashboard/schedule": "Classroom", "/dashboard/lessons": "Classroom", "/dashboard/homework": "Classroom",
  "/dashboard/lectures": "Classroom", "/dashboard/discuss": "Classroom", "/dashboard/courses": "Classroom",
  "/dashboard/exam-timetable": "Exams", "/dashboard/tests": "Exams", "/dashboard/marks": "Exams", "/dashboard/results": "Exams",
  "/dashboard/report-cards": "Exams", "/dashboard/exam-cell": "Exams", "/dashboard/seating": "Exams", "/dashboard/scripts": "Exams",
  "/dashboard/question-papers": "Exams", "/dashboard/invigilation": "Exams", "/dashboard/revaluation": "Exams", "/dashboard/supplementary": "Exams",
  "/dashboard/relaxations": "Exams", "/dashboard/returns": "Exams", "/dashboard/transcripts": "Exams", "/dashboard/graduation": "Exams",
  "/dashboard/progress": "Insights", "/dashboard/reports": "Insights", "/dashboard/accreditation": "Insights", "/dashboard/outcomes": "Insights", "/dashboard/outcomes/surveys": "Insights", "/dashboard/course-feedback": "Insights",
  "/dashboard/students": "Records", "/dashboard/students/manage": "Records", "/dashboard/details": "Records", "/dashboard/portfolio": "Records", "/dashboard/id-card": "Records",
  "/dashboard/admissions": "Admissions", "/dashboard/admissions/meritto": "Admissions", "/dashboard/front-desk": "Admissions", "/dashboard/promotion": "Admissions",
  "/dashboard/leave": "Care", "/dashboard/discipline": "Care", "/dashboard/health": "Care", "/dashboard/health-room": "Care",
  "/dashboard/announcements": "Messages", "/dashboard/forms": "Messages", "/dashboard/calendar": "Messages", "/dashboard/contacts": "Messages", "/dashboard/talk": "Messages", "/dashboard/twin": "Messages",
  "/dashboard/transport": "Services", "/dashboard/transport/riders": "Services", "/dashboard/library": "Services", "/dashboard/hostel": "Services",
  "/dashboard/inventory": "Services", "/dashboard/purchase": "Services", "/dashboard/gate-scan": "Services", "/dashboard/facilities": "Services", "/dashboard/requests": "Services",
  "/dashboard/allotments": "Teaching", "/dashboard/workload": "Teaching", "/dashboard/substitutions": "Teaching",
};
function bySub<T extends { href: string }>(list: T[]): { sub: string; items: T[] }[] {
  const out: { sub: string; items: T[] }[] = [];
  for (const i of list) {
    const sub = SUB[i.href] ?? "";
    const g = out.find((o) => o.sub === sub) ?? (out.push({ sub, items: [] }), out[out.length - 1]);
    g.items.push(i);
  }
  return out.sort((a, b) => (a.sub === "" ? -1 : b.sub === "" ? 1 : 0));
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
  twin = null,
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
  /** Investor demo only (the server passes it after its demo checks): Twin AI and Twin Agent buttons. */
  twin?: TwinCtx | null;
  children: React.ReactNode;
}) {
  // design-time frame colour (owner, 5 Dec), remembered on this browser; black is the default
  const frame = useSyncExternalStore(frameSub, frameNow, () => "black" as const);
  // design-time School / College preview for the student home: a cookie the server reads, then a refresh
  const kind = useSyncExternalStore(frameSub, () => (typeof document !== "undefined" && document.cookie.includes("ct-design-kind=college") ? "college" : "school"), () => "school" as const);
  const pickKind = (k: "school" | "college") => { setKindCookie(k); window.location.reload(); };
  const pickFrame = (f: "black" | "grey") => { try { localStorage.setItem("ct-frame", f); } catch { /* storage off */ } window.dispatchEvent(new Event("ct-frame")); };
  const bName = brand?.name || SCHOOL.name;
  const bPlace = brand?.place ?? SCHOOL.place;
  // Every PDF download uses this institution's name on its letterhead.
  useEffect(() => { setPdfSchool(bPlace ? `${bName}, ${bPlace}` : bName); }, [bName, bPlace]);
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
  const [folded, setFolded] = useState(false);
  const isStaffRole = role === "principal" || role === "office" || role === "class_teacher" || role === "subject_teacher";
  const isDashboard = pathname === "/dashboard";

  // Longest matching address wins, so /transport/riders lights up its own entry.
  const matches = (href: string) => href === "/dashboard" ? isDashboard : pathname === href || pathname.startsWith(`${href}/`);
  const activeHref = items.map((i) => i.href).filter(matches).sort((a, b) => b.length - a.length)[0];
  const isActive = (href: string) => href === activeHref;
  const universityActive = pathname === "/dashboard/university" || pathname.startsWith("/dashboard/university/");

  const strip = STRIP_ROLES.includes(role);
  const groups = NAV_GROUPS.filter((g) => items.some((i) => i.group === g) || (g === "campus" && !!opsHref));
  const activeGroup = items.find((i) => i.href === activeHref)?.group;
  const [picked, setPicked] = useState<NavGroup | null>(null);
  useEffect(() => { setPicked(null); }, [pathname]);
  const shown: NavGroup = picked ?? activeGroup ?? groups[0] ?? "home";

  const label = (labelKey: string) => (labelKey === "nav.talk" && talkName ? talkName : t(labelKey));
  // a student or parent's "students" area is their own record: call it Profile (owner, 5 Dec: "Students" read as staff)
  const own = role === "student" || role === "guardian";
  const areaName = (g: NavGroup) => (g === "duties" ? t("navGroup.duties") : g === "students" && own ? "Profile" : AREA[g].label);
  // No name twice in the panel: an item called like its area (or Home's "Dashboard") says what it is.
  const itemName = (item: (typeof items)[number]) => {
    const l = label(item.labelKey);
    if (item.href === "/dashboard") return "Overview";
    return l === areaName(item.group) ? (item.group === "students" || item.group === "staff" ? `All ${l.toLowerCase()}` : "Overview") : l;
  };
  // Breadcrumb trail from the menu: Home › Area › Page (the area's own first page is not repeated).
  const activeItem = items.find((i) => i.href === activeHref);
  const trail: CrumbLink[] = !activeItem || activeItem.href === "/dashboard" ? [] : (() => {
    const first = items.find((i) => i.group === activeItem.group)!;
    const out: CrumbLink[] = [{ href: hrefFor("/dashboard"), label: "Home" }, { href: hrefFor(first.href), label: areaName(activeItem.group) }];
    if (activeItem.href !== first.href) out.push({ href: hrefFor(activeItem.href), label: label(activeItem.labelKey) });
    return out;
  })();
  const itemLink = (item: (typeof items)[number], onDone?: () => void) => {
    const isTalk = item.labelKey === "nav.talk" && !!talkHref;
    const on = isActive(item.href);
    return (
      <Link key={item.href + item.labelKey} href={isTalk ? talkHref! : hrefFor(item.href)}
        target={isTalk ? "_blank" : undefined} rel={isTalk ? "noopener" : undefined}
        onClick={onDone} aria-current={on ? "page" : undefined}
        className={cn("flex min-h-7 items-center gap-2 rounded-[6px] px-3 py-1 text-[14px] leading-5 text-[var(--ct-text)] transition-colors duration-100",
          on ? "ct-nav-on" : "ct-nav-item")}>
        <span className="min-w-0 flex-1 truncate">{itemName(item)}</span>
        {item.labelKey === "nav.talk" && talkName && <TalkUnreadBadge />}
      </Link>
    );
  };
  const opsLink = opsHref ? (
    <a href={opsHref} title="Hostel, mess, transport, library, front desk, gate and stores: opens Eternity Operations"
      className="flex min-h-7 items-center rounded-[6px] px-3 py-1 text-[14px] leading-5 text-[var(--ct-text)] hover:bg-[var(--ct-paper-hover)]">Operations</a>
  ) : null;
  const universityLink = university ? (
    <Link href="/dashboard/university" aria-current={universityActive ? "page" : undefined}
      className={cn("mb-2 block rounded-[var(--ct-r)] border border-[var(--ct-line)] px-3 py-2", universityActive ? "bg-[var(--ct-paper-on)]" : "bg-[var(--ct-page)] hover:bg-[var(--ct-paper-hover)]")}>
      <span className="block text-[13px] font-semibold">{university.name}</span>
      {university.activeCampusName && <span className="block text-[12px] text-[var(--ct-muted)]">In {university.activeCampusName} switch</span>}
    </Link>
  ) : null;

  // One area's pages (strip roles), or the whole menu in groups (everyone else, and the phone drawer).
  const panelArea = (
    <nav aria-label={areaName(shown)} className="flex flex-col px-2 pb-3 pt-0">
      {universityLink}
      {/* the institution's logo and name at the top of the panel, plain (no box); a campus name under it when there is one */}
      <div className="ct-frame-brand mb-2 flex h-16 shrink-0 items-center gap-3 px-3">
        <span className="lg:hidden"><Mark logo={bLogo} mono={bMono} name={bName} size={32} /></span>
        <span className="min-w-0 leading-tight">
          <span className="ct-frame-name line-clamp-2 block text-[14px] font-semibold leading-[18px] text-[var(--ct-text)]" title={bName}>{bName}</span>
          {university?.activeCampusName && <span className="ct-frame-place block truncate text-[12px] text-[var(--ct-muted)]">{university.activeCampusName}</span>}
        </span>
      </div>
      {(() => { const list = items.filter((i) => i.group === shown && !(i.labelKey === "nav.talk" && talkHref)); /* TALK sits on the black bar instead */ const parts = bySub(list);
        return parts.length < 2 ? list.map((i) => itemLink(i)) : parts.map((p) => (
          p.sub ? (
            // a group folds up or down from its heading; the group holding the open page starts open
            <details key={p.sub} className="ct-navgrp" open>
              <summary className="ct-navgrp-head">
                <span>{p.sub}</span>
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden className="ct-navgrp-chev"><path d="M5.5 12L10 7.5L14.5 12" /></svg>
              </summary>
              {p.items.map((i) => itemLink(i))}
            </details>
          ) : <div key="top">{p.items.map((i) => itemLink(i))}</div>
        )); })()}
      {shown === "campus" && opsLink}
    </nav>
  );
  const fullMenu = (onDone?: () => void) => (
    <nav aria-label="Menu" className="flex flex-col px-2 py-3">
      {universityLink}
      {NAV_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g);
        const ops = g === "campus" && !!opsHref;
        if (!list.length && !ops) return null;
        return (
          <div key={g} className={cn(g !== "home" && "mt-3")}>
            {g !== "home" && <div className="px-3 pb-1.5 pt-3 text-[12px] font-medium leading-4 text-[var(--ct-muted)]">{areaName(g)}</div>}
            {list.map((i) => itemLink(i, onDone))}
            {ops && opsLink}
          </div>
        );
      })}
    </nav>
  );

  const initials = name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const person = (
    <div className="p-3">
      {institutions.length > 1 && (
        <details className="mb-2 rounded-[var(--ct-r)] border border-[var(--ct-line)] bg-[var(--ct-page)]">
          <summary className="cursor-pointer list-none px-3 py-2 text-[13px]">Switch institution ({institutions.length})</summary>
          <ul className="border-t border-[var(--ct-line)] py-1">
            {institutions.map((i) => (
              <li key={`${i.slug}-${i.role}`}>
                <a href={`https://${i.slug}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/dashboard`} aria-current={i.current ? "true" : undefined}
                  className={cn("block px-3 py-1.5 text-[13px] hover:bg-[var(--ct-paper-hover)]", i.current && "font-semibold")}>
                  {i.name}<span className="block text-[12px] font-normal text-[var(--ct-muted)]">{i.role === "staff" ? "Staff" : i.role === "guardian" ? "Parent" : "Student"}{i.current ? " here now" : ""}</span>
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      {switchView && (
        <form action={switchViewAction.bind(null, switchView)} className="mb-2">
          <button type="submit" className="ct-btn w-full justify-start">{switchView === "guardian" ? "Switch to parent view" : "Switch to staff view"}</button>
        </form>
      )}
      <button onClick={() => { setOpen(false); setMenuOpen(true); }} aria-haspopup="dialog"
        className={cn("flex w-full items-center gap-2.5 rounded-[var(--ct-r)] px-2 py-1.5 text-left hover:bg-[var(--ct-paper-hover)]", strip && "lg:hidden")}>
        <span className="ct-face h-8 w-8 text-[12px]">{initials}</span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13px] font-semibold">{name}</span>
          <span className="block truncate text-[12px] text-[var(--ct-muted)]">{roleLabel}</span>
        </span>
      </button>
    </div>
  );

  const head = (
    <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
      {!strip && <Mark logo={bLogo} mono={bMono} name={bName} size={28} />}
      <div className="min-w-0 leading-tight">
        <div className="truncate font-[family-name:var(--ct-title)] text-[14px] font-bold">{bName}</div>
        {bPlace && <div className="truncate text-[12px] text-[var(--ct-muted)]">{bPlace}</div>}
      </div>
    </div>
  );

  // An area with a single page needs no panel (the strip already names it).
  const single = strip && !university && !(shown === "campus" && opsHref) && items.filter((i) => i.group === shown).length <= 1;
  const panelOff = folded; // the panel always shows (it carries the institution card), unless folded away
  void single;
  const cols = strip ? (panelOff ? "lg:grid-cols-[76px_1fr]" : "lg:grid-cols-[76px_280px_1fr]") : (folded ? "lg:grid-cols-[1fr]" : "lg:grid-cols-[248px_1fr]");

  return (
    <NavProgress>
    <CrumbProvider>
    <Theme theme={themes[defaultThemeSlug]}>
    <div className={cn("ct min-h-dvh bg-[var(--ct-page)] lg:grid", cols)} data-frame={frame}>
      {strip && (
        <aside className="sticky top-0 z-40 hidden h-dvh flex-col bg-[var(--ct-strip)] text-[var(--ct-strip-text)] lg:flex">
          {/* the institution's logo in the top-left corner, level with the black top bar (owner, 5 Dec); the areas start below it */}
          <div className="flex h-16 shrink-0 items-center justify-center"><Mark logo={bLogo} mono={bMono} name={bName} size={36} bare /></div>
          <nav aria-label="Areas" className="flex flex-1 flex-col gap-1 overflow-y-auto px-1.5 pb-2 pt-4">
            {groups.map((g) => {
              const on = g === shown;
              const cls = cn("relative flex min-h-16 w-full flex-col items-center justify-center gap-1 rounded-[6px] px-0.5 py-2.5 text-[12px] font-medium leading-4 transition-colors",
                on ? "ct-rail-on font-semibold text-white" : "text-[#9d9da6] hover:text-white"); // TALK-style: no box, a glowing line marks the area
              const inner = (
                <>
                  <SetIcon name={AREA[g].icon} size={20} />
                  <span>{g === "duties" ? AREA.duties.label : areaName(g)}</span>
                </>
              );
              // every area opens on the first tab of its own panel; Home always opens the role's home (and clears a picked area)
              if (g === "home") return <Link key={g} href={hrefFor("/dashboard")} onClick={() => { setPicked(null); setFolded(false); }} aria-current={isDashboard ? "page" : undefined} className={cls}>{inner}</Link>;
              const first = bySub(items.filter((i) => i.group === g && !(i.labelKey === "nav.talk" && talkHref)))[0]?.items[0];   // the panel's top entry
              return first
                ? <Link key={g} href={hrefFor(first.href)} onClick={() => { setPicked(g); setFolded(false); }} aria-current={on ? "page" : undefined} className={cls}>{inner}</Link>
                : <button key={g} type="button" aria-pressed={on} onClick={() => { setPicked(g); setFolded(false); }} className={cls}>{inner}</button>;
            })}
            {/* TALK last on the black bar (owner, 5 Dec), only where this person has TALK */}
            {talkHref && items.some((i) => i.labelKey === "nav.talk") && (
              <Link href={talkHref} target="_blank" rel="noopener" className="relative flex min-h-16 w-full flex-col items-center justify-center gap-1 rounded-[6px] px-0.5 py-2.5 text-[12px] font-medium leading-4 text-[#9d9da6] transition-colors hover:text-white">
                <SetIcon name="talk" size={20} />
                <span>TALK</span>
                <TalkUnreadBadge />
              </Link>
            )}
          </nav>
          {twin && TwinDemo && <TwinDemo ctx={twin} variant="rail" />}
          {/* my profile on the black bar (owner, 4 Dec): the picture opens a small profile card; sign out is its own icon below */}
          <details className="ct-me relative mx-auto mb-3">
            <summary aria-label={`${name}, ${roleLabel}: profile`} title={name}
              className="flex cursor-pointer list-none rounded-[10px] ring-2 ring-transparent transition hover:ring-white/40 [&::-webkit-details-marker]:hidden"><Face name={name} size={40} /></summary>
            <div className="ct-me-card flex-wrap">
              <Face name={name} size={48} />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[14px] font-semibold text-[var(--ct-text)]">{name}</span>
                <span className="block truncate text-[12px] text-[var(--ct-muted)]">{roleLabel}</span>
                {(role === "student" || role === "guardian") && <Link href="/dashboard/details" className="mt-2 inline-block text-[13px] font-medium text-[var(--ct-link)] hover:underline">Personal details</Link>}
              </span>
              {/* page background trial (owner, 16 Dec): its own full-width line under the name; remove once one is picked */}
              <BgSwitch className="basis-full" />
            </div>
          </details>
          <button type="button" onClick={() => setMenuOpen(true)} aria-haspopup="dialog" aria-label="Sign out" title="Sign out"
            className="mx-auto mb-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--ct-strip-text)] transition hover:bg-[var(--ct-strip-hover)] hover:text-white">
            <SetIcon name="sign-out" size={18} />
          </button>
          <button type="button" onClick={() => setFolded((f) => !f)} aria-label={folded ? "Show panel" : "Hide panel"} title={folded ? "Show panel" : "Hide panel"}
            className="flex h-11 shrink-0 items-center justify-center text-[16px] hover:text-white">{folded ? "»" : "«"}</button>
        </aside>
      )}
      <aside className={cn("ct-frame-side sticky top-0 hidden h-dvh flex-col bg-white", !(strip ? panelOff : folded) && "lg:flex")}>
        {!strip && head}
        <div className="flex-1 overflow-y-auto">{strip ? panelArea : fullMenu()}{!strip && twin && TwinDemo && <div className="px-2 pb-3"><TwinDemo ctx={twin} /></div>}</div>
        {person}
        {/* our brand at the foot of the panel: the CampusTwin wordmark, then "A product of Eternity" in Reddit Sans caps */}
        <div className="flex flex-col items-center px-5 pb-5 pt-2 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand wordmark */}
          <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" width={118} height={21} className="block h-auto w-[118px]" />
          <div className="mt-1.5 text-[10px] font-normal tracking-[0.14em] text-[var(--ct-muted)]" style={{ fontFamily: "var(--font-body), sans-serif" }}>A PRODUCT OF ETERNITY INC</div>
        </div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-[rgb(23_23_26/0.35)]" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-[86%] max-w-[320px] flex-col bg-white shadow-[var(--ct-shadow-pop)]">
            <div className="flex h-14 items-center justify-between px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <Mark logo={bLogo} mono={bMono} name={bName} size={28} />
                <span className="truncate font-[family-name:var(--ct-title)] text-[14px] font-bold">{bName}</span>
              </div>
              <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="flex h-11 w-11 items-center justify-center"><Glyph d={CLOSE} /></button>
            </div>
            <div className="flex-1 overflow-y-auto">{fullMenu(() => setOpen(false))}</div>
            {/* page background trial (owner, 16 Dec): phones; remove once one is picked */}
            <BgSwitch className="px-4 pt-3" />
            {person}
          </aside>
        </div>
      )}

      <SignOutModal open={menuOpen} onClose={() => setMenuOpen(false)}
        promptLabel={t("dashboard.logoutPrompt")} confirmLabel={t("dashboard.confirmSignOut")} cancelLabel={t("dashboard.cancel")} />

      <div className="ct-frame-col flex min-w-0 flex-col bg-[var(--ct-canvas)]">
        <header className="ct-frame-top sticky top-0 z-30 flex h-14 items-center gap-3 bg-[var(--ct-canvas)] px-3 sm:px-6 lg:h-16 lg:px-8">
          <button aria-label="Menu" onClick={() => setOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center lg:hidden"><Glyph d={MENU} /></button>
          {!strip && (
            <button aria-label={folded ? "Show menu" : "Hide menu"} title={folded ? "Show menu" : "Hide menu"} onClick={() => setFolded((f) => !f)}
              className="hidden h-8 w-8 items-center justify-center rounded-[var(--ct-r-sm)] text-[var(--ct-muted)] hover:bg-[var(--ct-paper)] hover:text-[var(--ct-text)] lg:flex"><Glyph d={MENU} size={18} /></button>
          )}
          {role !== "transport" && <SearchBox placeholder={t(isStaffRole ? "x.searchEverything" : "x.searchFamily")} />}
          <div className="ml-auto flex items-center gap-1">
            {/* design-time only: flip the frame between black and grey (not on the live site) */}
            {process.env.NODE_ENV !== "production" && role === "student" && isDashboard && (
              <span className="ct-frame-switch mr-2 hidden lg:inline-flex" role="group" aria-label="Institution kind (design preview)">
                {(["school", "college"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => pickKind(k)}>{k === "school" ? "School" : "College"}</button>
                ))}
              </span>
            )}
            {process.env.NODE_ENV !== "production" && (
              <span className="ct-frame-switch mr-2 hidden lg:inline-flex" role="group" aria-label="Frame colour (design preview)">
                {(["black", "grey"] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={frame === f} onClick={() => pickFrame(f)}>{f === "black" ? "Black" : "Grey"}</button>
                ))}
              </span>
            )}
            {role === "guardian" && isDashboard && <LocaleSwitcher />}
            {role !== "student" && role !== "guardian" && role !== "transport" && <ProductSwitcher />}
            <Link href="/dashboard/notifications" aria-label={unreadNow ? `Notifications, ${unreadNow} unread` : "Notifications"} title="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-[var(--ct-r)] text-[var(--ct-text-2)] hover:bg-[var(--ct-paper)] hover:text-[var(--ct-text)]">
              <Glyph d={BELL} />
              {unreadNow > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--ct-crimson)] ring-2 ring-white" aria-hidden />}
            </Link>
          </div>
        </header>

        <main data-phonebar={barItems.length > 0 ? "" : undefined}
          className={cn("ct-frame-main w-full flex-1 px-4 py-4 lg:px-8 lg:pb-8 lg:pt-5", barItems.length > 0 && "pb-[calc(68px+env(safe-area-inset-bottom))] lg:pb-6")}>
          {role === "guardian" && <Suspense fallback={null}><ChildFromUrl /></Suspense>}
          <div className={cn(isDashboard ? "" : "mx-auto max-w-[1240px]")}><Breadcrumbs trail={trail} /></div>
          {children}
        </main>

        {barItems.length > 0 && (
          <nav aria-label="Quick pages" className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--ct-line)] bg-[var(--ct-page)] pb-[env(safe-area-inset-bottom)] lg:hidden">
            <ul className="grid h-14 grid-cols-5">
              {[{ href: "/dashboard", labelKey: "nav.dashboard", group: "home" as NavGroup }, ...barItems].map((item) => {
                const on = item.href === "/dashboard" ? isDashboard : isActive(item.href);
                return (
                  <li key={item.href} className="min-w-0">
                    <Link href={hrefFor(item.href)} aria-current={on ? "page" : undefined}
                      className={cn("flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight", on ? "font-semibold text-[var(--ct-text)]" : "text-[var(--ct-muted)]")}>
                      <SetIcon name={AREA[item.group].icon} size={20} />
                      <span className="block max-w-full truncate">{t(item.labelKey)}</span>
                    </Link>
                  </li>
                );
              })}
              <li className="min-w-0">
                <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="flex h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] text-[var(--ct-muted)]">
                  <Glyph d={MENU} /><span>Menu</span>
                </button>
              </li>
            </ul>
          </nav>
        )}
      </div>
    </div>
    </Theme>
    </CrumbProvider>
    </NavProgress>
  );
}
