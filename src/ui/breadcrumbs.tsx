"use client";
// The way back on a phone: one arrow with the name of the page above, over the title. Computers have no line above the
// title (design, 24 Dec 2026): the second menu says where you are, and an opened record or a full-width page draws a small
// round arrow beside its own title (the page header's job, not the shell's).
// A page still adds the name of what is open below the menu page with <Crumb items={["VIII-A", "Aarav Basu"]} />, so the
// arrow leads back to the menu page itself.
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

// `trail` is Home, the area and the menu page (computed by the shell); the page's own tail follows. The page title already
// names where you are, so the way back is the last page before it.
export function PhoneBack({ trail }: { trail: CrumbLink[] }) {
  const { tail } = useContext(CrumbCtx);
  if (trail.length < 2 && !tail.length) return null;
  const parent = (tail.length ? trail : trail.slice(0, -1)).at(-1);
  return parent ? <BackLink href={parent.href} label={parent.label} /> : null;
}

// Phone only: one back arrow with the parent's name.
function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link prefetch={false} href={href} className="mb-2 inline-flex min-h-9 items-center gap-1 text-[14px] font-medium text-[var(--ct-text-2)] lg:hidden">
      <Icon name="chevron-left" size={16} />{label}
    </Link>
  );
}
