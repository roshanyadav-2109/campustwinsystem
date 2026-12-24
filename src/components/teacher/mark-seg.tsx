"use client";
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
      <button type="button" aria-pressed={!absent} onClick={() => onSet(false)}>Present</button>
      <button type="button" aria-pressed={absent} onClick={() => onSet(true)}>Absent</button>
    </span>
  );
}
