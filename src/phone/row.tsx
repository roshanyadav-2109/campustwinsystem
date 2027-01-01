// A row of any list on a phone that has no words of its own: what it is on top, then its values after each other on one or two quiet lines. A value
// keeps its heading only where it would mean nothing without it ("Members 200"), see say.ts.
import { isValidElement, type ReactNode } from "react";
import { needsHeading } from "./say";

const wordsOf = (n: ReactNode): string => (n == null || typeof n === "boolean" ? "" : typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(wordsOf).join(" ")
  : isValidElement<{ children?: ReactNode; text?: unknown; name?: unknown }>(n) ? wordsOf(n.props.children) || (typeof n.props.name === "string" ? n.props.name : typeof n.props.text === "string" ? n.props.text : "abc") : "");

export function PhoneRow({ lead, items }: { lead: ReactNode; items: { head: string; value: ReactNode }[] }) {
  const shown = items.filter((i) => i.value != null && i.value !== "" && i.value !== false);
  return (
    <span className="pr">
      <span className="pr-lead">{lead}</span>
      {shown.length > 0 && <span className="pr-in">{shown.map((i) => <span key={i.head}>{needsHeading(i.head, wordsOf(i.value)) && <em>{i.head}</em>}{i.value}</span>)}</span>}
    </span>
  );
}
