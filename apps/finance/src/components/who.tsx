"use client";
// The person's photo beside the name, wherever a name shows (owner, 27 and 30 Dec 2026). Without a photo: the default picture, never a letter.
// An ID number is never written beside a name: it has its own column. A list only says which person each row is; all rows ask together, once.
import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { faces } from "@/app/(app)/faces-action";

type Got = { photo: string | null; gender: string | null; at: number };
const KEEP = 5 * 60 * 1000, MOST = 500;
type Key = number | string; // the person's id, or their admission number where a list has only that
const got = new Map<Key, Got>(), waiting = new Set<Key>(), asked = new Set<Key>(), watching = new Set<() => void>();
let due = false;
async function ask() {
  due = false;
  const ids = [...waiting];
  waiting.clear();
  for (let i = 0; i < ids.length; i += MOST) {
    const some = ids.slice(i, i + MOST);
    let rows: Awaited<ReturnType<typeof faces>> = {}, at = Date.now();
    try { rows = await faces(some); } catch { at = 0; /* the default picture now, asked again next time */ }
    for (const id of some) { const r = rows[typeof id === "string" ? `c:${id}` : id]; got.set(id, { photo: r?.[0] ?? null, gender: r?.[1] ?? null, at }); asked.delete(id); }
    watching.forEach((f) => f());
  }
}
function want(id: Key) {
  const have = got.get(id);
  if (asked.has(id) || (have && Date.now() - have.at < KEEP)) return;
  asked.add(id); waiting.add(id);
  if (!due) { due = true; setTimeout(ask, 0); }
}
const watch = (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; };
const drawing = (g?: string | null) => (/^m(ale)?$/i.test(g ?? "") ? "male" : /^f(emale)?$/i.test(g ?? "") ? "female" : "person");

export function Face({ id, size = 32 }: { id?: Key | null; size?: number }) {
  const f = useSyncExternalStore(watch, () => (id ? got.get(id) : undefined), () => undefined);
  useEffect(() => { if (id) want(id); }, [id]);
  const box = { width: size, height: size };
  // eslint-disable-next-line @next/next/no-img-element -- small stored photo, sized here
  return <img src={f?.photo ?? `/avatars/${drawing(f?.gender)}.svg`} alt="" width={size} height={size} loading="lazy" style={box} className="shrink-0 rounded-full bg-[#eff1f5] object-cover object-top print:hidden" />;
}
/** The photo, the name and at most one small line (never the ID number). */
export function Who({ id, name, href, small, size = 32, children }: { id?: Key | null; name: string; href?: string; small?: React.ReactNode; size?: number; children?: React.ReactNode }) {
  const body = <><Face id={id} size={size} /><span className="min-w-0"><span className={`block font-medium text-cx-text ${href ? "group-hover/who:text-cx-link" : ""}`}>{name}</span>{small && <span className="block text-[12.5px] text-cx-text-2">{small}</span>}</span></>;
  const cls = "group/who inline-flex min-w-0 items-center gap-2.5 align-middle";
  const who = href ? <Link href={href} className={cls}>{body}</Link> : <span className={cls}>{body}</span>;
  return children ? <span className="flex flex-wrap items-center gap-2.5">{who}{children}</span> : who;
}
