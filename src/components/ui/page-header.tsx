export function PageHeader({
  eyebrow,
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
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="t-label mb-1 hidden sm:block">{eyebrow}</div>}
        <h1 className="t-h1 text-ink-900">{title}</h1>
        {description && <p className="mt-1 hidden max-w-2xl text-[14px] text-ink-500 sm:block">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
