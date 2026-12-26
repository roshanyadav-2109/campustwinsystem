"use client";
// Which child the parent's home is about. The choice is kept in this browser and follows the parent to every other page.
import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Face } from "@/ui/parts";
import { CHILD_KEY, setChosenChild } from "@/lib/chosen-child";

export function ChildSwitch({ kids, shown }: { kids: { id: number; name: string; gender?: string | null; photo?: string | null; section: string | null }[]; shown: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const choose = (id: number) => { setChosenChild(id); start(() => router.refresh()); };
  // the page was made for the child in the cookie. A choice only this browser's storage knows is followed; with none, or one who is
  // not this parent's (another parent used this browser), the child shown becomes the chosen one, so the other pages open the same.
  const asked = useRef(false); // once: a browser that keeps no cookies would ask for ever
  useEffect(() => {
    let stored = 0;
    try { stored = Number(localStorage.getItem(CHILD_KEY)); } catch { return; }
    if (stored === shown || asked.current) return;
    asked.current = true;
    const known = kids.some((k) => k.id === stored);
    setChosenChild(known ? stored : shown);
    if (known) router.refresh();
  }, [kids, shown, router]);
  if (kids.length < 2) return null;
  return (
    <div role="group" aria-label="Choose a child" aria-busy={pending} className="mb-4 flex flex-wrap gap-2">
      {kids.map((k) => (
        <button key={k.id} type="button" aria-pressed={k.id === shown} disabled={pending} onClick={() => { if (k.id !== shown) choose(k.id); }}
          className={`flex min-h-[52px] cursor-pointer items-center gap-3 rounded-lg px-4 py-2 text-left transition-opacity ${pending ? "opacity-60" : ""} ${k.id === shown ? "bg-[var(--k-on)] font-semibold" : "bg-panel hover:bg-[var(--k-sec2)]"}`}>
          <Face name={k.name} photo={k.photo} gender={k.gender} official={false} size={32} still /><span>{k.name}{k.section && <span className="block font-normal">{k.section}</span>}</span>
        </button>
      ))}
    </div>
  );
}
