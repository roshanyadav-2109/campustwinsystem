
// The page's head (owner, 25 Dec 2026: no back arrow and no title on a section page). The title stays for screen readers;
// an item page (one opened from a list, given `back`) keeps its item's name, without the arrow. Actions sit at the right end.
export function PageHeader({
  title,
  description,
  actions,
  back,
  own,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  /** on a phone the title is this name, not the menu's */
  own?: boolean;
}) {
  return (
    <div className={`kc-head mb-4 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2${back || actions ? "" : " kc-head-none"}`}>
      <h1 className={back ? "t-h1 min-w-0 text-ink-900" : own ? "sr-only ph-own" : "sr-only"}>{title}</h1>
      {/* no line under or beside a page title; `description` stays for screen readers */}
      {description && <span className="sr-only">{description}</span>}
      {actions && <div className="kc-head-end ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
