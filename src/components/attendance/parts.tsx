// Attendance building blocks. The shared parts live in src/ui/parts.tsx; this file keeps the
// Attendance names so the screens import as before. Works in server and client components.
import type { IconName } from "@/components/console/icons";
import { Card as SharedCard, Empty as SharedEmpty } from "@/ui/parts";
export { PageHead, Face, Clear, Track, Gauge, Ring, Metric, Delta, Split, MiniBar, Badge, Info, fmtNum, fmtPct } from "@/ui/parts";

// A white card: tinted icon tile + 16px title, an optional slot on the right, the body, and a
// small solid "View details" button bottom-left when it opens a page.
export function Card({ icon, title, href, more = "View details", right, className = "", children }: {
  icon?: IconName; title?: string; href?: string; more?: string; right?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return <SharedCard icon={icon} title={title} href={href} more={more === "Open" ? "View details" : more} right={right} className={className}>{children}</SharedCard>;
}

// Empty: illustration slot, one short line, one next step.
export function Empty({ title, line, action, icon = "attendance" }: { title: string; line?: React.ReactNode; action?: React.ReactNode; icon?: IconName }) {
  return <SharedEmpty icon={icon} title={title} line={line} action={action} className="py-10" />;
}
