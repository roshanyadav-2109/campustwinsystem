export function PageHeader({
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    // Semrush page title: 20/600, the note on the same line, actions on the right. The eyebrow is the
    // breadcrumb's job now, so it is not shown.
    <div className="mb-4 flex min-h-8 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <h1 className="t-h1 text-ink-900">{title}</h1>
        {/* no explanation line under or beside a page title (owner, 5 Dec); `description` stays for screen readers */}
        {description && <span className="sr-only">{description}</span>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
