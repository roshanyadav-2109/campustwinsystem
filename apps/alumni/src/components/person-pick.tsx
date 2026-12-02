"use client";
import { useEffect, useRef, useState } from "react";
import { findAlumni, type Found } from "@/app/(app)/find-people";
import { inputCls } from "@/components/ui";

// Pick a verified alumnus by typing part of the name (or their number). The chosen id goes into a hidden field `name`.
// With `go`, picking opens that address instead (for example a form that prefills from the alumnus), with {id} replaced.
export function PersonPick({ name, id, placeholder = "Type a name", go, required }: { name?: string; id: string; placeholder?: string; go?: string; required?: boolean }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (picked || q.trim().length < 2) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await findAlumni(q);
      if (n === seq.current) { setList(r); setBusy(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [q, picked]);
  const choose = (p: Found) => {
    if (go) { window.location.assign(go.replace("{id}", String(p.id))); return; }
    setPicked(p); setQ(`${p.full_name}${p.batch_year ? ` (${p.batch_year})` : ""}`); setList([]);
  };
  return (
    <div className="relative">
      {name && <input type="hidden" name={name} value={picked?.id ?? ""} />}
      <input id={id} value={q} required={required} autoComplete="off" placeholder={placeholder} className={inputCls}
        onChange={(e) => { setQ(e.target.value); setPicked(null); setList([]); setBusy(true); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !picked && list.length) { e.preventDefault(); choose(list[0]); } }} />
      {!picked && q.trim().length >= 2 && (list.length > 0 || !busy) && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-cx-line bg-cx-card py-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
          {list.length ? list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => choose(p)} className="flex min-h-10 w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[14px] hover:bg-cx-raised sm:min-h-0">
                <span className="truncate text-cx-text">{p.full_name}</span>
                <span className="shrink-0 text-[12.5px] text-cx-muted">{[p.batch_year, p.programme].filter(Boolean).join(", ")}</span>
              </button>
            </li>
          )) : <li className="px-3 py-2 text-[13px] text-cx-muted">No verified alumnus matches.</li>}
        </ul>
      )}
    </div>
  );
}
