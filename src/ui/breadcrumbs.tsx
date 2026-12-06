"use client";
// Breadcrumbs above the page title (desktop): Home › Area › Page › record, like Semrush.
// Built from the menu the person already has (navFor items + area names), so every page gets it
// from its address. A page adds its record or view name with <Crumb items={["VIII-A", "Aarav Basu"]} />.
// Phone: one back arrow with the parent's name instead.
import { createContext, useContext, useEffect, useState } from "react";
import Link from "@/components/ui/hover-link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/console/icons";

type Ctx = { tail: string[]; setTail: (t: string[]) => void };
const CrumbCtx = createContext<Ctx>({ tail: [], setTail: () => {} });

export function CrumbProvider({ children }: { children: React.ReactNode }) {
  const [tail, setTail] = useState<string[]>([]);
  const pathname = usePathname();
  useEffect(() => { setTail([]); }, [pathname]);
  return <CrumbCtx.Provider value={{ tail, setTail }}>{children}</CrumbCtx.Provider>;
}

// A page (or its tabs) names what is open below the menu page: a view, a section, a person.
export function Crumb({ items }: { items: (string | null | undefined)[] }) {
  const { setTail } = useContext(CrumbCtx);
  const key = items.filter(Boolean).join("\u0000");
  useEffect(() => { setTail(key ? key.split("\u0000") : []); }, [key, setTail]);
  return null;
}

export type CrumbLink = { href: string; label: string };

// `trail` is Home, the area and the menu page (computed by the shell); the page's own tail follows.
export function Breadcrumbs({ trail }: { trail: CrumbLink[] }) {
  const { tail } = useContext(CrumbCtx);
  if (trail.length < 2 && !tail.length) return null;
  const all: { href?: string; label: string }[] = [...trail, ...tail.map((label) => ({ label }))];
  // The page title already names where you are, so the trail stops at its parent (no "Admissions" twice).
  const parts = all.slice(0, -1);
  const parent = [...parts].reverse().find((p) => p.href);
  if (parts.length < 2) return parent?.href ? <BackLink href={parent.href} label={parent.label} /> : null;
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 hidden lg:block">
        <ol className="flex flex-wrap items-center gap-1.5 text-[14px] leading-5">
          {parts.map((p, i) => (
            <li key={`${i}-${p.label}`} className="flex min-w-0 items-center gap-1">
              {i > 0 && <Icon name="chevron-right" size={16} className="shrink-0 text-[var(--ct-faint)]" />}{/* Semrush: a 16px chevron, light grey */}
              {!p.href
                ? <span className="truncate text-[var(--ct-muted)]">{p.label}</span>
                : <Link prefetch={false} href={p.href} className="truncate text-[var(--ct-muted)] transition-colors hover:text-[var(--ct-link)] hover:underline">{p.label}</Link>}
            </li>
          ))}
        </ol>
      </nav>
      {parent?.href && <BackLink href={parent.href} label={parent.label} />}
    </>
  );
}

// Phone only: one back arrow with the parent's name.
function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link prefetch={false} href={href} className="mb-2 inline-flex min-h-9 items-center gap-1 text-[14px] font-medium text-[var(--ct-text-2)] lg:hidden">
      <Icon name="chevron-left" size={16} />{label}
    </Link>
  );
}
