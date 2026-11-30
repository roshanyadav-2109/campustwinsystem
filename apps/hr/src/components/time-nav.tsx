import Link from "next/link";

// Small tab strip shared by the attendance and leave set-up pages.
export function TimeTabs({ items, current }: { items: { href: string; label: string }[]; current: string }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-1 border-b border-cx-line pb-2" aria-label="Sections">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.href === current ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 text-[13.5px] ${i.href === current ? "bg-cx-sel font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-hover hover:text-cx-text"}`}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export const ATTENDANCE_TABS = [
  { href: "/attendance/shifts", label: "Shifts and rosters" },
  { href: "/attendance/import", label: "Import punches" },
  { href: "/attendance/machines", label: "Machines" },
  { href: "/attendance/qr", label: "Gate codes" },
  { href: "/register/month", label: "Monthly summary" },
];
export const LEAVE_TABS = [
  { href: "/leave/policy", label: "Leave types" },
  { href: "/leave/holidays", label: "Holiday calendars" },
  { href: "/leave/team", label: "Team calendar" },
];
