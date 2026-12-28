"use client";
import { useEffect, useRef } from "react";
import { Icon } from "@/ui/icon";

/** A longer list that opens in place, so the home stays short. A link to something inside it (#staff-leave) opens it. */
export function Fold({ title, same, children }: { title: string; /** what is inside begins with the same title */ same?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const show = () => {
      const id = decodeURIComponent(location.hash.slice(1)), el = id ? document.getElementById(id) : null;
      if (!el || !box.current?.contains(el)) return;
      box.current.open = true;
      el.scrollIntoView({ block: "start" });
    };
    show();
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, []);
  return <details ref={box} className={same ? "ph-fold is-same" : "ph-fold"}><summary><h2>{title}</h2><Icon name="chevron-down" size={16} /></summary><div>{children}</div></details>;
}
