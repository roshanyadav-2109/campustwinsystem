"use client";
// A student's or a teacher's photo beside the name, wherever a name shows (owner, 26 and 27 Dec 2026). A list only has to say
// which person each row is: the names on screen ask together, once, and a photo is fetched only for rows that are shown.
// Not for lists that must stay anonymous or official (marking by code, registers, printed papers): the photo never prints.
import { useEffect, useSyncExternalStore } from "react";
import { staffFaces, studentFaces } from "@/app/dashboard/students/faces-action";
import { Face } from "@/ui/parts";

type Got = { photo: string | null; gender: string | null; at: number };
const KEEP = 5 * 60 * 1000, MOST = 500;
type Ask = typeof studentFaces;
function store(read: Ask) {
  const got = new Map<number, Got>(), waiting = new Set<number>(), asked = new Set<number>(), watching = new Set<() => void>();
  let due = false;
  async function ask() {
    due = false;
    const ids = [...waiting];
    waiting.clear();
    for (let i = 0; i < ids.length; i += MOST) {
      const some = ids.slice(i, i + MOST);
      let rows: Awaited<ReturnType<Ask>> = {}, at = Date.now();
      try { rows = await read(some); } catch { at = 0; /* shows the default picture, and is asked again next time */ }
      for (const id of some) { const r = rows[id]; got.set(id, { photo: r?.[0] ?? null, gender: r?.[1] ?? null, at }); asked.delete(id); }
      watching.forEach((f) => f());
    }
  }
  return {
    get: (id: number) => got.get(id),
    watch: (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; },
    want(id: number) {
      const have = got.get(id);
      if (asked.has(id) || (have && Date.now() - have.at < KEEP)) return;
      asked.add(id); waiting.add(id);
      if (!due) { due = true; setTimeout(ask, 0); }
    },
  };
}
const students = store(studentFaces), staff = store(staffFaces);
type FaceProps = { id: number | null | undefined; name: string; size?: number; still?: boolean };
type NameProps = FaceProps & { children?: React.ReactNode };

/** The photo alone, for a row or tile that lays the name out itself. `still`: inside a button or label, so no big view. */
export const StudentFace = (p: FaceProps) => <OneFace {...p} of={students} />;
/** The same for a teacher or other staff: `id` is the staff id. */
export const StaffFace = (p: FaceProps) => <OneFace {...p} of={staff} />;

function OneFace({ id, name, size = 28, still, of }: FaceProps & { of: typeof students }) {
  const face = useSyncExternalStore(of.watch, () => (id ? of.get(id) : undefined), () => undefined);
  useEffect(() => { if (id) of.want(id); }, [id, of]);
  if (!id) return null;
  return (
    <span aria-hidden={still || undefined} className="inline-flex shrink-0 align-middle print:hidden" style={{ minWidth: size, height: size }}>
      {face && <Face name={name} photo={face.photo} gender={face.gender} official={false} size={size} still={still} />}
    </span>
  );
}

/** The photo, then the name. The name stays the first words of the cell, so sorting and filtering read it as before. */
export const StudentName = (p: NameProps) => <Named {...p} of={students} />;
export const StaffName = (p: NameProps) => <Named {...p} of={staff} />;

function Named({ id, name, size = 28, still, children, of }: NameProps & { of: typeof students }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-3 align-middle">
      <OneFace id={id} name={name} size={size} still={still} of={of} />
      <span className="min-w-0">{children ?? name}</span>
    </span>
  );
}
