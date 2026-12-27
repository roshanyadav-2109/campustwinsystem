"use client";
// A student's photo beside the name, wherever staff see students listed (owner, 26 Dec 2026). A list only has to say which
// student each row is: the names on screen ask together, once, and a photo is fetched only for rows that are shown.
// Not for lists that must stay anonymous or official (marking by code, registers, printed papers): the photo never prints.
import { useEffect, useSyncExternalStore } from "react";
import { studentFaces } from "@/app/dashboard/students/faces-action";
import { Face } from "@/ui/parts";

type Got = { photo: string | null; gender: string | null; at: number };
const KEEP = 5 * 60 * 1000, MOST = 500;
const got = new Map<number, Got>(), waiting = new Set<number>(), asked = new Set<number>(), watching = new Set<() => void>();
let due = false;
const watch = (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; };

async function ask() {
  due = false;
  const ids = [...waiting];
  waiting.clear();
  for (let i = 0; i < ids.length; i += MOST) {
    const some = ids.slice(i, i + MOST);
    let rows: Awaited<ReturnType<typeof studentFaces>> = {}, at = Date.now();
    try { rows = await studentFaces(some); } catch { at = 0; /* shows the default picture, and is asked again next time */ }
    for (const id of some) { const r = rows[id]; got.set(id, { photo: r?.[0] ?? null, gender: r?.[1] ?? null, at }); asked.delete(id); }
    watching.forEach((f) => f());
  }
}

function want(id: number) {
  const have = got.get(id);
  if (asked.has(id) || (have && Date.now() - have.at < KEEP)) return;
  asked.add(id); waiting.add(id);
  if (!due) { due = true; setTimeout(ask, 0); }
}

/** The photo alone, for a row or tile that lays the name out itself. `still`: inside a button or label, so no big view. */
export function StudentFace({ id, name, size = 28, still }: { id: number | null | undefined; name: string; size?: number; still?: boolean }) {
  const face = useSyncExternalStore(watch, () => (id ? got.get(id) : undefined), () => undefined);
  useEffect(() => { if (id) want(id); }, [id]);
  if (!id) return null;
  return (
    <span aria-hidden={still || undefined} className="inline-flex shrink-0 align-middle print:hidden" style={{ minWidth: size, height: size }}>
      {face && <Face name={name} photo={face.photo} gender={face.gender} official={false} size={size} still={still} />}
    </span>
  );
}

/** The photo, then the name. The name stays the first words of the cell, so sorting and filtering read it as before. */
export function StudentName({ id, name, size = 28, still, children }: { id: number | null | undefined; name: string; size?: number; still?: boolean; children?: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-3 align-middle">
      <StudentFace id={id} name={name} size={size} still={still} />
      <span className="min-w-0">{children ?? name}</span>
    </span>
  );
}
