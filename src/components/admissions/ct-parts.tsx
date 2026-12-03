// Admissions building blocks. The shared parts live in src/ui/parts.tsx; this file keeps the
// Admissions names so the screens import as before.
import { Icon } from "@/components/console/icons";
import { Card, Empty, PageHead } from "@/ui/parts";
import Link from "@/components/ui/hover-link";
export { ChannelMark, Metric, Split, Track, MiniBar, Badge, Info, Face, Gauge } from "@/ui/parts";

// Page title row: title, a short line under it, a quiet way back, and the page's buttons on the right.
export function AdmHead({ title, sub, back, actions }: {
  title: string; sub?: React.ReactNode; back?: { href: string; label: string }; actions?: React.ReactNode;
}) {
  return <PageHead title={title} sub={sub} back={back}>{actions}</PageHead>;
}

// A designed empty or no-access state: illustration slot, one line, an optional second line, one next step.
export function Plain({ title, hint, next }: { title: string; hint?: string; next?: { href: string; label: string } }) {
  return (
    <div className="mx-auto max-w-[1240px]">
      <section className="ct-card px-5 py-8">
        <Empty icon="admissions" title={title} line={hint}
          action={next && <Link href={next.href} className="ct-btn ct-btn-primary">{next.label}</Link>} />
      </section>
    </div>
  );
}

// The line after a save: green with a dot when it worked, amber with a dot when something needs fixing.
export type Msg = { ok: boolean; text: string } | null;
export function SaveLine({ m, className = "" }: { m: Msg; className?: string }) {
  if (!m || !m.text) return null;
  return <span role={m.ok ? "status" : "alert"} className={`ct-status ${m.ok ? "ct-ok" : "ct-warn"} ${className}`}>{m.text}</span>;
}

// A white card with the standard head row (tinted icon tile, title, optional right side).
export function AdmCard({ icon, title, right, className = "", children }: {
  icon?: Parameters<typeof Icon>[0]["name"]; title: string; right?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return <Card icon={icon} tone="violet" title={title} right={right} className={className}>{children}</Card>;
}
