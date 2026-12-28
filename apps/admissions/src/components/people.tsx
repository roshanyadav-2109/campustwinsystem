import Link from "next/link";
import { Face, Letter } from "@/components/dash/marks";

/** A student in a list: letter, name, and one small line under it. */
export function Student({ href, name, small, size = 34 }: { href?: string; name: string; small?: React.ReactNode; size?: number }) {
  const text = <><Letter name={name} size={size} /><span className="min-w-0"><span className="block truncate text-[13.5px] font-medium group-hover/st:text-cx-link">{name}</span>{small && <span className="block truncate text-[12.5px] text-cx-muted">{small}</span>}</span></>;
  return href ? <Link href={href} className="group/st flex min-w-0 items-center gap-3">{text}</Link> : <span className="group/st flex min-w-0 items-center gap-3">{text}</span>;
}
/** A colleague: face and name. */
export function Staff({ name, photo, none = "Nobody yet" }: { name?: string | null; photo?: string | null; none?: string }) {
  return name ? <span className="flex min-w-0 items-center gap-2.5"><Face name={name} photo={photo} /><span className="truncate">{name}</span></span> : <span className="text-cx-muted">{none}</span>;
}
export function Interest({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-cx-faint">Not set</span>;
  const [bg, ink] = value === "hot" ? ["#ffe9ed", "#c1223f"] : value === "warm" ? ["#fff0df", "#a8560a"] : ["#e8f2fe", "#1f6fd6"];
  return <span className="inline-flex h-[26px] items-center rounded-md px-2.5 text-[12.5px] font-medium" style={{ background: bg, color: ink }}>{value.charAt(0).toUpperCase() + value.slice(1)}</span>;
}
