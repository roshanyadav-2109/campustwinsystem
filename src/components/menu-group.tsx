"use client";
import { useId, useState, useSyncExternalStore } from "react";
import { ShellIcon } from "@/ui/shell-icons";

// A heading of the second menu with its pages (owner, 27 Dec 2026): the arrow folds them away, and each person's folded
// headings stay folded on this device. Everything is open until someone folds it.
const KEY = "ct-menu-folded";
const read = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]; } catch { return []; } };
const still = () => () => {};

export function MenuGroup({ id, name, children }: { id: string; name: string; children: React.ReactNode }) {
  const saved = useSyncExternalStore(still, () => read().includes(id), () => false);
  const [picked, setPicked] = useState<boolean | null>(null);
  const folded = picked ?? saved, list = useId();
  const turn = () => {
    const next = !folded;
    setPicked(next);
    try { localStorage.setItem(KEY, JSON.stringify([...read().filter((x) => x !== id), ...(next ? [id] : [])])); } catch { /* not kept */ }
  };
  return (
    <div className="sh-grp" data-folded={folded ? "" : undefined}>
      <h2><button type="button" aria-expanded={!folded} aria-controls={list} onClick={turn}>{name}<ShellIcon name="caret-down" size={16} /></button></h2>
      <div id={list} className="sh-grp-in" inert={folded}><div>{children}</div></div>
    </div>
  );
}
