"use client";
// What the graduation office's tabs share: loading a tab's data, running a step and saying how it went, a course to find by
// typing, a small list whose rows can be removed, and the words of a condition that is met or not.
import { useCallback, useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Fld, IconBtn, Input, Note } from "@/ui/parts";
import { ConfirmDialog, Switch } from "@/ui/kit";
import type { Opt } from "@/components/graduation/staff-graduation";

export type Res = { ok: true; message?: string } | { ok: false; error: string };
export type Act = (fn: () => Promise<Res>, after?: () => void) => void;
/** The page's title row and tabs, with this tab's own buttons at the right. */
export type Head = (buttons?: React.ReactNode) => React.ReactNode;

/** Loads a tab's data (again when key changes) and runs its steps: the answer is kept in msg and the data is read again. */
export function useDesk<T>(load: () => Promise<({ ok: true } & T) | { ok: false; error: string }>, key: string | number, after?: { refreshPage?: boolean }) {
  const [got, setGot] = useState<{ key: string | number; value: { ok: true } & T } | null>(null);
  const data = got && got.key === key ? got.value : null; // never the rows of the batch or programme looked at before
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const read = useCallback(async (live: () => boolean = () => true) => {
    const r = await load();
    if (!live()) return;
    if (r.ok) { setGot({ key, value: r }); setError(null); } else setError(r.error);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let on = true; start(async () => { await read(() => on); }); return () => { on = false; }; }, [read]);
  const act: Act = (fn, then) => { setMsg(null); start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error });
    if (r.ok) then?.();
    await read();
    if (r.ok && after?.refreshPage) router.refresh();
  }); };
  return { data, error, msg, setMsg, pending, act, reload: () => start(async () => { await read(); }), note: msg && <Note ok={msg.ok}>{msg.text}</Note> };
}

export const Loading = () => <p role="status" className="py-6">Loading</p>;
export const matches = (q: string, ...words: (string | null | undefined)[]) => !q.trim() || words.join(" ").toLowerCase().includes(q.trim().toLowerCase());

/** A course found by typing its code or name; the browser suggests the matching ones. Gives 0 while nothing is chosen. */
export function CourseField({ label, courses, onChange, hint, start = "" }: { label: string; courses: Opt[]; onChange: (id: number) => void; hint?: string; start?: string }) {
  const id = useId();
  const [text, setText] = useState(start);
  const find = (t: string) => { const q = t.trim().toLowerCase(); return q ? courses.find((c) => c.label.toLowerCase() === q) ?? courses.find((c) => c.label.toLowerCase().startsWith(`${q} `)) : undefined; };
  return (
    <Fld label={label} htmlFor={id} hint={hint ?? "Type its code or name, then choose it"} error={text.trim().length > 3 && !find(text) && !courses.some((c) => c.label.toLowerCase().includes(text.trim().toLowerCase())) ? "No course like this" : null}>
      <Input id={id} list={`${id}-l`} autoComplete="off" value={text} onChange={(e) => { setText(e.target.value); onChange(find(e.target.value)?.id ?? 0); }} />
      <datalist id={`${id}-l`}>{courses.map((c) => <option key={c.id} value={c.label} />)}</datalist>
    </Fld>
  );
}

/** A heading, its button and a small table; each row may be removed after a question. */
export function PartList({ title, button, columns, rows, empty, pending, removeWord = "Remove", question = (n) => `Remove ${n}?` }: {
  title: string; button?: React.ReactNode; columns: string[]; empty: string; pending: boolean; removeWord?: string; question?: (name: string) => string;
  rows: { key: number | string; name: string; /** a student's picture, before the name */ face?: React.ReactNode; cells: React.ReactNode[]; remove?: () => void }[];
}) {
  const [asking, setAsking] = useState<number | string | null>(null);
  const cur = rows.find((r) => r.key === asking);
  const can = rows.some((r) => r.remove);
  return (
    <section className="mt-9">
      <div className="mb-3 flex min-h-[34px] flex-wrap items-center gap-2"><h2 className="mr-auto text-[15.5px] font-semibold leading-[22px]">{title}</h2>{button}</div>
      {!rows.length ? <p>{empty}</p> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr>{columns.map((c, i) => <th key={c} className={i > 1 ? "max-lg:hidden" : undefined}>{c}</th>)}{can && <th className="kc-go"><span className="sr-only">{removeWord}</span></th>}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><th scope="row">{r.face ? <span className="flex items-center gap-3">{r.face}{r.name}</span> : r.name}</th>{r.cells.map((c, i) => <td key={i} className={i > 0 ? "max-lg:hidden" : undefined}>{c}</td>)}{can && <td className="kc-go">{r.remove && <IconBtn icon="trash" label={`${removeWord} ${r.name}`} disabled={pending} onClick={() => setAsking(r.key)} />}</td>}</tr>)}</tbody>
        </table>
      )}
      <ConfirmDialog open={!!cur} onClose={() => setAsking(null)} busy={pending} title={question(cur?.name ?? "")} confirm={removeWord} onConfirm={() => { cur?.remove?.(); setAsking(null); }} />
    </section>
  );
}

/** A switch with its words before it, on one line. */
export function OnOff({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <div className="flex items-center justify-between gap-4"><span className="font-semibold">{label}</span><Switch label={label} checked={on} disabled={disabled} onChange={(v) => { onChange(v); }} /></div>;
}
export const SaveBtn = ({ pending, disabled, children }: { pending: boolean; disabled?: boolean; children: string }) => <Btn type="submit" kind="primary" className="self-start" disabled={pending || disabled}>{pending ? "Saving…" : children}</Btn>;
