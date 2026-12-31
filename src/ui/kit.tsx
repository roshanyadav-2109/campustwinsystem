// The approved design's shared pieces that did not exist before. Server and client safe; the ones that need a browser are in
// ./controls and re-exported here, so a page imports everything from "@/ui/kit". How to use each: ./README.md. Styles: kit.css.
import { Children } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "./icon";

export { Icon, type IconName, type GlyphName } from "./icon";
export { Sign, AttendanceMark, OpenButton, BackButton, Bar } from "./marks";
export { FileIcon, FileName, FileFamilyProvider, type FileFamily } from "./file-icon";
export { Switch, Checkbox, Radio, Choices, ConfirmDialog, SidePanel, MarkCell, StateButton, type ButtonState } from "./controls";

/** What everyone or everything on the page shares, between the title and the table: small label, stronger value, no icons.
 *  Empty values are left out. */
export function FactsRow({ facts, className = "" }: { facts: [label: string, value: React.ReactNode][]; className?: string }) {
  const shown = facts.filter(([, v]) => v != null && v !== "" && v !== false);
  if (!shown.length) return null;
  return <dl className={`kc-facts ${className}`}>{shown.map(([k, v]) => <div key={k} data-long={typeof v === "string" && v.length > 22 ? "" : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** The list of facts in a side panel or a details section: a light label column and white values. */
export function FactsTable({ facts, className = "" }: { facts: [label: string, value: React.ReactNode][]; className?: string }) {
  return (
    <table className={`kc-table kc-ft w-full ${className}`}>
      <tbody>{facts.filter(([, v]) => v != null && v !== "" && v !== false).map(([k, v]) => <tr key={k}><th scope="row" className="w-32">{k}</th><td>{v}</td></tr>)}</tbody>
    </table>
  );
}

/** One row of insight blocks above the list. Four at most: more are not drawn. */
export function InsightRow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const all = Children.toArray(children).slice(0, 4);
  if (!all.length) return null;
  return <div className={`kc-ins ${className}`} style={{ ["--n" as string]: all.length } as React.CSSProperties}>{all}</div>;
}

/** One insight: a title, one figure, an optional change and its words, and a small graph or line (children) at the foot.
 *  bad: the figure is a problem (red). change: better says whether it is good news, whichever way it went. */
export function Insight({ wide, title, href, figure, bad, good, change, word, right, children }: {
  /** a state that is settled and well, in green with its tick ("Approved") */ good?: boolean; /** the block's own menu, at the end of its title */ right?: React.ReactNode;
  title: string; href?: string; figure?: React.ReactNode; bad?: boolean; /** computers only: a phone says the same elsewhere on the page */ wide?: boolean;
  change?: { by: string; up: boolean; better?: boolean }; word?: React.ReactNode; children?: React.ReactNode;
}) {
  const h = <h2>{title}{href && <Icon name="caret-right" size={12} />}</h2>;
  return (
    <section data-wide={wide ? "" : undefined}>
      {right ? <div className="kc-ins-top">{h}{right}</div> : href ? <Link href={href}>{h}</Link> : h}
      {(figure != null || word) && (
        <p className={`kc-ins-f${bad ? " is-bad" : good ? " is-good" : ""}${typeof figure === "string" && !/\d/.test(figure) && !good ? " is-word" : ""}`}>
          {figure != null && <b>{figure}</b>}
          {change && <Change {...change} />}
          {word && <span className={typeof word === "string" && word.startsWith("/") ? "-ml-[3px]" : undefined}>{word}</span>}
        </p>
      )}
      {children && <div className="kc-ins-b">{children}</div>}
    </section>
  );
}

/** Small facts under a figure: the name, and its value right beside it, one size, never pushed to the far edge. */
export function Pairs({ rows }: { rows: [label: string, value: React.ReactNode][] }) {
  const shown = rows.filter(([, v]) => v != null && v !== "" && v !== false);
  return shown.length ? <dl className="kc-pairs">{shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null;
}

/** A change since last time: a bold figure with a solid arrow. Green when it is better, red when it is worse. */
export function Change({ by, up, better = up }: { by: string; up: boolean; better?: boolean }) {
  return (
    <span className={`kc-delta tabular ${better ? "is-up" : "is-down"}`}>
      <Icon name={up ? "solid-arrow-up" : "solid-arrow-down"} size={17} /><span className="sr-only">{up ? "up" : "down"}</span>{by}
    </span>
  );
}
