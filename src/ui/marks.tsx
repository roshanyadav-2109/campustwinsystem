// Small marks and round buttons of the approved design. Server and client safe. Styles: kit.css.
import Link from "@/components/ui/hover-link";
import { Icon } from "./icon";

/** The round mark of a result: ok (green tick), no (red cross), leave (blue calendar). label: what a screen reader says and
 *  what shows on hover; leave it out only when the word stands beside the mark. */
export function Sign({ kind, label, size = 21 }: { kind: "ok" | "no" | "leave"; label?: string; size?: number }) {
  return (
    <span className={`kc-sign is-${kind}`} style={{ width: size, height: size }} {...(label ? { role: "img", "aria-label": label, title: label } : { "aria-hidden": true })}>
      <Icon name={`sign-${kind}`} size={Math.round(size * (kind === "leave" ? 0.67 : 0.8))} />
    </span>
  );
}

const ATT = { present: ["ok", "Present"], absent: ["no", "Absent"], leave: ["leave", "On leave"] } as const;
/** Attendance: a tick, a cross, or a calendar for leave. word: show the word beside it (in details, not in lists). */
export function AttendanceMark({ status, word, size = 21 }: { status: "present" | "absent" | "leave"; word?: boolean; size?: number }) {
  const [kind, text] = ATT[status];
  return word ? <span className="kc-word" data-tone={kind === "ok" ? "ok" : kind === "no" ? "bad" : undefined}><Sign kind={kind} size={18} />{text}</span> : <Sign kind={kind} label={text} size={size} />;
}

/** The round arrow that ends a row which opens something. A link with href, a button with onClick. label: "Details, Asha Rao". */
export function OpenButton({ label, href, open, onClick, className = "" }: { label: string; href?: string; open?: boolean; onClick?: () => void; className?: string }) {
  const inner = <Icon name="caret-right" size={11} />;
  if (href) return <Link href={href} className={`kc-rd ${className}`} aria-label={label} title={label}>{inner}</Link>;
  return <button type="button" className={`kc-rd ${className}`} aria-label={label} title={label} aria-expanded={open ?? false} onClick={onClick}>{inner}</button>;
}

/** The way back, left of a title. No words are shown; its name is "Back to Marks". PageHeader and PageHead draw it from `back`. */
export function BackButton({ href, label }: { href: string; label: string }) {
  const name = /^back\b/i.test(label) ? label : `Back to ${label}`;
  return (
    <Link href={href} className="kc-rd" data-back="" aria-label={name} title={name}><Icon name="caret-left" size={11} /></Link>
  );
}

/** A thin bar: a share of the whole, with an optional line at a minimum. bad: it is under that minimum (red). */
export function Bar({ pct, mark, bad, good, label, width = "100%" }: { pct: number; mark?: number; bad?: boolean; /** the right one: green */ good?: boolean; label: string; width?: number | string }) {
  const at = (n: number) => `${Math.max(0, Math.min(100, n))}%`;
  return <span className={`kc-bar${bad ? " is-bad" : good ? " is-good" : ""}`} role="img" aria-label={label} style={{ width }}><i style={{ width: at(pct) }} />{mark != null && <u style={{ left: at(mark) }} />}</span>;
}
