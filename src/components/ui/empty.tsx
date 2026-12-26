import { cn } from "@/lib/utils";
import type { IconComponent } from "@/components/icons";
import { Illustration, type IllustrationName } from "./illustration";
export { Illustration, type ArtName } from "./illustration";

// Empty state that tells the user what to do next (brief §5.6). `art` picks the
// illustration; without one it shows the general "nothing here yet" picture.
// `icon` is still accepted from older call sites but no longer drawn.
export function EmptyState({
  art = "nothing-yet",
  size = 160,
  title,
  hint,
  className,
  children,
}: {
  art?: IllustrationName;
  size?: 96 | 120 | 160;
  icon?: IconComponent;
  title: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("kc-empty w-full min-w-0 flex flex-col items-center justify-center px-3 py-4 text-center", className)}>
      <Illustration name={art} size={size} className="mb-2 max-w-full" />
      <p className="text-[15px] font-semibold text-ink-900">{title}</p>
      {hint && <div className="mt-1 max-w-sm text-[13px] text-ink-500">{hint}</div>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
