"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Page tabs for facilities and maintenance. The first tab is the area's own address, so it is matched exactly
// (the shared Tabs would light it up on every sub-page); the others also match their detail pages.
function ExactTabs({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Sections">
      {items.map((t, i) => {
        const on = i === 0 ? path === t.href || /^\/maintenance\/\d+$/.test(path) && t.href === "/maintenance" : path === t.href || path.startsWith(t.href + "/");
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] transition-colors ${on ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const FacilityTabs = ({ desk }: { desk: boolean }) => (
  <ExactTabs items={[{ href: "/facilities", label: "Register" }, { href: "/facilities/bookings", label: "Bookings" }, ...(desk ? [{ href: "/facilities/approvals", label: "Approvals" }] : [])]} />
);
export const MaintenanceTabs = () => (
  <ExactTabs items={[{ href: "/maintenance", label: "Requests" }, { href: "/maintenance/work", label: "Work orders" }, { href: "/maintenance/preventive", label: "Preventive" }, { href: "/maintenance/sla", label: "Time to fix" }]} />
);
