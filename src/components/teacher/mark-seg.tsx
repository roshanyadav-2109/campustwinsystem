"use client";
// A tick and a cross, no words (owner, 1 Jan 2027): grey until chosen, then green or red. kit.css draws them.
// Present or Absent for one student, as in the day register: one press, or P and A on the keyboard, which go on to the next student.
export function MarkSeg({ name, absent, onSet }: { name: string; absent: boolean; onSet: (absent: boolean) => void }) {
  return (
    <span className="ct-seg ct-att shrink-0" role="group" data-mark="" aria-label={name} onKeyDown={(e) => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey || e.altKey || (k !== "p" && k !== "a")) return;
      e.preventDefault();
      onSet(k === "a");
      const all = [...(e.currentTarget.closest("table")?.querySelectorAll<HTMLElement>("[data-mark]") ?? [])];
      all[all.indexOf(e.currentTarget) + 1]?.querySelector<HTMLElement>("button")?.focus();
    }}>
      <button type="button" aria-pressed={!absent} title="Present" onClick={() => onSet(false)}><span className="sr-only">Present</span></button>
      <button type="button" aria-pressed={absent} title="Absent" onClick={() => onSet(true)}><span className="sr-only">Absent</span></button>
    </span>
  );
}

// How many are present and absent so far, said with the same two signs.
export function MarkCount({ present, absent }: { present: number; absent: number }) {
  return (
    <span className="ct-mc">
      <b data-s="present"><span className="sr-only">Present </span>{present}</b>
      <b data-s="absent"><span className="sr-only">Absent </span>{absent}</b>
    </span>
  );
}
