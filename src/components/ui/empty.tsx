import { cn } from "@/lib/utils";
import type { IconComponent } from "@/components/icons";
import { Illustration, type IllustrationName } from "./illustration";
export { Illustration, type ArtName } from "./illustration";

// Empty state that tells the user what to do next (brief §5.6). `art` picks the
// illustration; without one it shows the general "nothing here yet" picture.
// `icon` is still accepted from older call sites but no longer drawn.
/** Only a page that is blocked, broken or not set up says a second line: what to do about it. Nothing here yet is one plain
 *  line (owner, 27 Dec 2026), so a hint passed with any other picture is not drawn. */
const TELLS = new Set<IllustrationName>(["error", "network-bad", "no-access", "not-set-up", "not-found", "session-expired", "coming-soon", "coming-soon-transport", "no-school-year", "no-bus-assigned"]);
export const tellsMore = (art: IllustrationName) => TELLS.has(art);

export function EmptyState({
  art = "nothing-yet",
  size = 220,
  title,
  hint,
  className,
  children,
}: {
  art?: IllustrationName;
  /** the picture's height: in a card, on a small page, on a page */
  size?: 150 | 170 | 220;
  icon?: IconComponent;
  title: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("kc-empty w-full min-w-0 flex flex-col items-center justify-center px-3 py-4 text-center", className)}>
      <Illustration name={art} size={size} className="mb-4 max-w-full" />
      <p className="max-w-md text-[15px] font-medium text-ink-900">{title}</p>
      {hint && tellsMore(art) && <div className="mt-1 max-w-sm text-[13px] text-ink-500">{hint}</div>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
