"use client";
// The menu on a phone (owner, 28 Dec 2026: "like ChatGPT on mobile"): a white page over the whole screen, large names, each
// section with a down arrow that opens its pages. The same sections, names and icons as the bars on a computer.
import { useEffect, useRef, useState } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/ui/icon";
import { ShellIcon, type ShellIconName } from "@/ui/shell-icons";

export type PhonePage = { key: string; name: string; href: string; on?: boolean; out?: boolean; badge?: React.ReactNode };
export type PhoneSection = { id: string; name: string; icon: ShellIconName; pages: PhonePage[] };

export function PhoneMenu({ head, top, sections, foot, start, onClose }: { head: React.ReactNode; top?: React.ReactNode; sections: PhoneSection[]; foot: React.ReactNode; /** open at first */ start?: string; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(start ?? null);
  const x = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; });
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null, root = document.documentElement;
    root.setAttribute("data-ct-menu", ""); x.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") shut.current();
      if (e.key !== "Tab" || !box.current) return; // the menu is the whole screen: Tab stays in it
      const all = [...box.current.querySelectorAll<HTMLElement>("a, button, summary")].filter((n) => n.offsetParent && !n.closest("[inert]"));
      const edge = e.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus(); }
    };
    const wide = matchMedia("(min-width: 1024px)"), grew = () => { if (wide.matches) shut.current(); };
    document.addEventListener("keydown", key); wide.addEventListener("change", grew);
    return () => { document.removeEventListener("keydown", key); wide.removeEventListener("change", grew); root.removeAttribute("data-ct-menu"); if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  const link = (p: PhonePage, icon?: ShellIconName) => (
    <Link key={p.key} href={p.href} onClick={onClose} aria-current={p.on ? "page" : undefined} target={p.out ? "_blank" : undefined} rel={p.out ? "noopener" : undefined} className={icon ? "pm-top" : "pm-page"}>
      {icon && <ShellIcon name={icon} size={24} />}<span>{p.name}</span>{p.badge}{p.out && <ShellIcon name="arrow-square-out" size={16} />}
    </Link>
  );
  return (
    <div ref={box} className="pm" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="pm-head">{head}<button ref={x} type="button" className="pm-x" aria-label="Close menu" onClick={onClose}><Icon name="x" size={18} /></button></div>
      <div className="pm-body">
        {top}
        <nav aria-label="Menu">
          {sections.map((s) => s.pages.length === 1 ? link({ ...s.pages[0], name: s.id === "home" ? s.name : s.pages[0].name }, s.icon) : (
            <div key={s.id}>
              <button type="button" className="pm-top" aria-expanded={open === s.id} aria-controls={`pm-${s.id}`} data-on={s.pages.some((p) => p.on) ? "" : undefined} onClick={() => setOpen(open === s.id ? null : s.id)}>
                <ShellIcon name={s.icon} size={24} /><span>{s.name}</span><ShellIcon name="caret-down" size={18} className="pm-arrow" />
              </button>
              <div id={`pm-${s.id}`} className="pm-in" inert={open !== s.id}><div>{s.pages.map((p) => link(p))}</div></div>
            </div>
          ))}
        </nav>
      </div>
      <div className="pm-foot">{foot}</div>
    </div>
  );
}
