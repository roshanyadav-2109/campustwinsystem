import { BackButton } from "@/ui/marks";

// The page title, with its actions at the right end. back: a small round arrow left of the title, only where the second
// menu is hidden or a record was opened from a list; no words are shown, its name is "Back to <label>".
export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="kc-head mb-4 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
      {back && <BackButton {...back} />}
      <h1 className="t-h1 min-w-0 text-ink-900">{title}</h1>
      {/* no line under or beside a page title; `description` stays for screen readers */}
      {description && <span className="sr-only">{description}</span>}
      {actions && <div className="kc-head-end ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
