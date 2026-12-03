// Fees building blocks. The shared parts live in src/ui/parts.tsx (one place for every area);
// this file keeps the Fees names so the screens import as before. Server and client safe.
import type { IconName } from "@/components/console/icons";
import { Card, Empty as SharedEmpty, CAT } from "@/ui/parts";
export { Fld, Note, Face, Tabs, Choice, Fig, Split, Track, MoneyMark, ModeMark, Metric, Delta, Gauge, Ring, MiniBar, Badge, Info } from "@/ui/parts";

// A white card: tinted icon tile + 16px title with a rule under it, things on the right, then the body.
export function Panel({ title, icon, meta, right, href, more, className = "", children, id }: {
  title?: React.ReactNode; icon?: IconName; meta?: React.ReactNode; right?: React.ReactNode; href?: string; more?: string; className?: string; children?: React.ReactNode; id?: string;
}) {
  return <Card id={id} title={title} icon={icon} tone={icon ? undefined : "teal"} meta={meta} right={right} href={href} more={more} className={className}>{children}</Card>;
}

// Nothing here yet: illustration slot, one line, one next step.
export function Empty({ title, next, className = "", icon = "fees" }: { title: string; next?: React.ReactNode; className?: string; icon?: IconName }) {
  return <SharedEmpty icon={icon} title={title} action={next} className={className} />;
}

// The category palette, in order (was the ink scale): parts of a whole and their dots.
export const INK = CAT;

// Classes reused across the fee forms.
export const INPUT = "ct-input w-full";
export const SELECT = "ct-select w-full";
const OFF = "disabled:cursor-not-allowed disabled:opacity-50";
export const BTN = `ct-btn ${OFF}`;
export const BTN_PRIMARY = `ct-btn ct-btn-primary ${OFF}`;
export const BTN_SM = `ct-btn h-7! px-2.5! text-[12.5px]! ${OFF}`;
export const BTN_QUIET = `ct-btn ct-btn-quiet h-7! px-2.5! text-[12.5px]! ${OFF}`;
