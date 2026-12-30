import { Who } from "@/components/who";
import Link from "next/link";
const TINTS = [["#e0f7ec", "#12875a"], ["#e4eafe", "#2b4fd8"], ["#efe8fd", "#6d3be8"], ["#ffeedd", "#b8610e"], ["#ffe6eb", "#cf2747"]];
const seed = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A student, customer or vendor without a photo: the first letter in a soft SQUARE (students square, colleagues round: owner, 28 Dec 2026). */
export function Letter({ name, size = 34 }: { name: string; size?: number }) {
  const [bg, ink] = TINTS[seed(name) % TINTS.length];
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-[5px] font-medium" style={{ width: size, height: size, background: bg, color: ink, fontSize: size * 0.42 }}>{name.trim().charAt(0).toUpperCase()}</span>;
}
/** "Asha Rao (VC/12)" is how the books name a student: the name and the number apart, so a list can put the number in its own column. */
export function nameAndNo(s: string): [name: string, no: string | null] {
  const m = /^(.*\S)\s*\(([^()]*\d[^()]*)\)$/.exec(s);
  return m ? [m[1], m[2]] : [s, null];
}
/** A person or firm in a list: picture, name, and one small line. */
export function Person({ name, small, href, size = 34 }: { name: string; small?: React.ReactNode; href?: string; size?: number }) {
  const [clean, no] = nameAndNo(name);
  if (no) return <Who id={no} name={clean} small={small} href={href} size={size} />;
  const text = <><Letter name={name} size={size} /><span className="min-w-0"><span className="block truncate text-[13.5px] font-medium group-hover/st:text-cx-link">{name}</span>{small && <span className="block truncate text-[12.5px] text-cx-muted">{small}</span>}</span></>;
  return href ? <Link href={href} className="group/st flex min-w-0 items-center gap-3">{text}</Link> : <span className="group/st flex min-w-0 items-center gap-3">{text}</span>;
}
