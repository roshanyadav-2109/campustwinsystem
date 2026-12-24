"use client";
import { useEffect, useRef, useState } from "react";
import { Textarea } from "@/components/ui/field";
import { findMentions, type Person } from "@/lib/talk-live";

// A post box with @mentions: typing "@" and a few letters suggests people of this TALK; picking one writes "@Name".
// When the post is sent, every picked "@Name" becomes "@[sf:<id>]" / "@[st:<id>]" (the database checks each one).
export type Picked = Map<string, string>; // name -> key ("sf:12")

const TOKEN = /@\[(sf|st):(\d{1,12})\]/g;

/** Text with tokens written as "@Name", and the names it uses (for editing a post). */
export function fromTokens(body: string, people: Record<string, string>): { text: string; picked: Picked } {
  const picked: Picked = new Map();
  const text = body.replace(TOKEN, (_m, k: string, id: string) => {
    const name = people[`${k}:${id}`];
    if (!name) return "@someone";
    picked.set(name, `${k}:${id}`);
    return `@${name}`;
  });
  return { text, picked };
}

/** "@Name" for every picked person turned into its token (longest names first). */
export function toTokens(text: string, picked: Picked): string {
  let out = text;
  for (const [name, key] of [...picked.entries()].sort((a, b) => b[0].length - a[0].length)) {
    out = out.split(`@${name}`).join(`@[${key}]`);
  }
  return out;
}

export function MentionBox({ value, onChange, picked, label, placeholder, className, id, required }: {
  value: string; onChange: (v: string) => void; picked: React.MutableRefObject<Picked>; label: string; placeholder?: string; className?: string; id?: string; required?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [found, setFound] = useState<Person[]>([]);
  const [pick, setPick] = useState(0);
  // the "@abc" just before the caret, if any
  const sense = (text: string, caret: number) => {
    const m = text.slice(0, caret).match(/(?:^|\s)@([A-Za-z][A-Za-z .'-]{1,30})$/);
    setQuery(m ? m[1] : null);
  };
  useEffect(() => {
    if (!query || query.trim().length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await findMentions(query.trim());
      if (live && r.ok) { setFound(r.data ?? []); setPick(0); }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [query]);
  const shown = query && query.trim().length >= 2 ? found : [];
  const choose = (p: Person) => {
    const el = box.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@([A-Za-z][A-Za-z .'-]{1,30})$/, `@${p.name} `);
    const next = before + value.slice(caret);
    picked.current.set(p.name, p.key);
    onChange(next);
    setQuery(null); setFound([]);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(before.length, before.length); });
  };
  return (
    <div className="relative">
      <Textarea ref={box} id={id} required={required} className={className} aria-label={label} placeholder={placeholder} value={value} maxLength={10000}
        onChange={(e) => { onChange(e.target.value); sense(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
        onKeyDown={(e) => {
          if (!shown.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setPick((i) => (i + 1) % shown.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setPick((i) => (i - 1 + shown.length) % shown.length); }
          else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); choose(shown[pick]); }
          else if (e.key === "Escape") { setQuery(null); }
        }} />
      {shown.length > 0 && (
        <ul role="listbox" aria-label="People to mention" className="absolute left-2 z-20 mt-1 w-72 rounded-[8px] bg-white py-1 text-[14px] text-ink-900 shadow-[0_8px_24px_rgba(0,0,0,0.14)]">
          {shown.map((p, i) => (
            <li key={p.key} role="option" aria-selected={i === pick}>
              <button type="button" className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left ${i === pick ? "bg-panel" : ""}`}
                onMouseDown={(e) => { e.preventDefault(); choose(p); }}>
                <span className="truncate font-medium text-ink-900">{p.name}</span>
                <span className="shrink-0 text-[13px]">{p.role}{p.campus ? `, ${p.campus}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
