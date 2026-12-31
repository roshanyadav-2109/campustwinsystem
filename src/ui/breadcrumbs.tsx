"use client";
// What is open below a menu page, for the phone's title and way back (src/phone/title.tsx). Computers have no line above the
// title (design, 24 Dec 2026): the second menu says where you are, and an opened record or a full-width page draws a small
// round arrow beside its own title (the page header's job, not the shell's).
// A page still adds the name of what is open below the menu page with <Crumb items={["VIII-A", "Aarav Basu"]} />, so the
// arrow leads back to the menu page itself.
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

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

/** What is open below the menu page. The phone's title reads it (src/phone/title.tsx). */
export const useCrumbTail = () => useContext(CrumbCtx).tail;
