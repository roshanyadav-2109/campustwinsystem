import { cn } from "@/lib/utils";

// A section of a page: light grey, no border (src/ui/kit.css .kc-card). A Card inside a Card is a white block; nothing goes
// deeper. A Card that only holds a table has no grey around it.
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("kc-card", className)}>{children}</div>;
}

export function CardHeader({
  eyebrow,
  title,
  action,
  className,
}: {
  eyebrow?: string;
  title?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    // On a narrow screen the buttons drop below the title rather than cutting it off.
    <div className={cn("kc-ch", className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        {/* The eyebrow names the panel ("Class comparison"); the title, when
            there is one too, says what it shows ("Average") and sits after it. */}
        <h3 className="kc-ch-t sm:truncate">{eyebrow || title}</h3>
        {title && eyebrow && <span className="kc-ch-s sm:truncate">{title}</span>}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("kc-cb", className)}>{children}</div>;
}
