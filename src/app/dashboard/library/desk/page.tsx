import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { KIND_LABEL, getHoldQueue, getOpacSetting, getProgrammes, getResources, getUsageReport } from "@/lib/data/opac";
import { runsLibrary } from "@/lib/library-child";
import { strParam } from "@/lib/utils";
import { Btn, Card, Empty, Input, Metric, PageHead, Tabs } from "@/ui/parts";
import { CsvButton } from "@/components/courses/csv-button";
import { HoldQueue, PublicSwitch, ResourceManager } from "@/components/library/desk";
import { LibTabs } from "@/components/library/opac";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/library/desk";
const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const VIEWS = [
  { key: "holds", label: "Reservations" },
  { key: "eresources", label: "E-resources" },
  { key: "usage", label: "Usage" },
  { key: "public", label: "Public catalogue" },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];
const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

// The library desk, for the catalogue and the e-library: the queue of reservations, the e-resources, the use of the library
// (searches, e-resource openings, loans, visits) with a CSV for NAAC 4.2, and the switch for the public catalogue.
// The office and a Librarian run it; the head reads the usage.
export default async function LibraryDeskPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const manage = runsLibrary(session);
  const views = manage ? VIEWS : VIEWS.filter((v) => v.key === "usage");
  const asked = strParam(sp.view);
  const view: ViewKey = views.find((v) => v.key === asked)?.key ?? views[0].key;
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHead title="Library" />
      <LibTabs active="desk" desk />
      <Tabs label="Library desk sections" items={views.map((v) => ({ href: `${BASE}?view=${v.key}`, label: v.label, active: v.key === view }))} />
      {view === "holds" && <HoldsView />}
      {view === "eresources" && <ResourcesView />}
      {view === "usage" && <UsageView from={day(strParam(sp.from))} to={day(strParam(sp.to))} />}
      {view === "public" && <PublicView slug={session.school.slug} />}
    </div>
  );
}

async function HoldsView() {
  const holds = await getHoldQueue();
  return (
    <Card title="Reservations" meta="Students and parents reserve a book that is out. The first in line is told when a copy is back, and has 3 days to collect it.">
      <HoldQueue holds={holds} />
    </Card>
  );
}

async function ResourcesView() {
  const [resources, programmes] = await Promise.all([getResources(), getProgrammes()]);
  return (
    <Card title="E-resources" meta="Links to e-books, e-journals, databases and videos. Nothing is uploaded here: members open the link you give.">
      <ResourceManager resources={resources} programmes={programmes} />
    </Card>
  );
}

async function PublicView({ slug }: { slug: string }) {
  const setting = await getOpacSetting();
  return (
    <Card title="Public catalogue" meta="An optional page for anyone, with no sign-in: the catalogue and whether a copy is in.">
      <PublicSwitch setting={setting} address={`https://${slug}.${BASE_DOMAIN}/opac`} />
    </Card>
  );
}

const KINDS_SEARCH = ["search", "search_empty"];
async function UsageView({ from, to }: { from: string | null; to: string | null }) {
  let rep;
  try { rep = await getUsageReport(from, to); } catch (e) {
    return <Card><Empty icon="library" title="No report" line={e instanceof Error ? e.message : "Try again."} /></Card>;
  }
  const sum = (f: (m: { kind: string; audience: string }) => boolean) => rep.months.filter(f).reduce((n, m) => n + m.n, 0);
  const member = (m: { audience: string }) => m.audience !== "public";
  const months = [...new Set(rep.months.map((m) => m.month))].sort();
  const rows = months.map((mo) => {
    const in_ = (f: (m: { kind: string; audience: string }) => boolean) => rep.months.filter((m) => m.month === mo && f(m)).reduce((n, m) => n + m.n, 0);
    return [mo,
      in_((m) => member(m) && KINDS_SEARCH.includes(m.kind)),
      in_((m) => member(m) && m.kind === "item_view"),
      in_((m) => m.kind === "resource_open"),
      in_((m) => m.kind === "hold"),
      in_((m) => !member(m) && KINDS_SEARCH.includes(m.kind)),
      in_((m) => !member(m) && m.kind === "item_view"),
    ];
  });
  const heads = ["Month", "Searches by members", "Titles viewed by members", "E-resource openings", "Reservations", "Public searches", "Public titles viewed"];
  const openings = sum((m) => m.kind === "resource_open");
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <form action={BASE} method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="view" value="usage" />
          <label className="flex flex-col gap-1.5 text-[12px]">From<Input type="date" name="from" defaultValue={rep.from} className="w-44" /></label>
          <label className="flex flex-col gap-1.5 text-[12px]">To<Input type="date" name="to" defaultValue={rep.to} className="w-44" /></label>
          <Btn type="submit" kind="primary">Show</Btn>
        </form>
      </Card>
      <Card flush>
        <div className="grid grid-cols-2 gap-5 p-5 sm:grid-cols-4">
          <Metric label="Searches by members" value={sum((m) => member(m) && KINDS_SEARCH.includes(m.kind))} zero={!sum((m) => member(m) && KINDS_SEARCH.includes(m.kind))} />
          <Metric label="E-resource openings" value={openings} zero={!openings} kind="in" />
          <Metric label="Public searches" value={sum((m) => !member(m) && KINDS_SEARCH.includes(m.kind))} zero={!sum((m) => !member(m) && KINDS_SEARCH.includes(m.kind))} />
          <Metric label="Reservations" value={sum((m) => m.kind === "hold")} zero={!sum((m) => m.kind === "hold")} />
          <Metric label="Books issued" value={rep.loans} zero={!rep.loans} />
          <Metric label="Members who borrowed" value={rep.borrowers} zero={!rep.borrowers} />
          <Metric label="Visits at the library door" value={rep.visits} zero={!rep.visits} />
          <Metric label="Titles and e-resources" value={`${rep.titles} and ${rep.resources_listed}`} />
        </div>
      </Card>
      <Card title="By month" right={<CsvButton filename={`library-usage-${rep.from}-to-${rep.to}.csv`} headers={heads} rows={rows} />}>
        {rows.length === 0 ? <p className="ct-meta">No searches or openings in this period yet. Counting started when the catalogue was switched on.</p> : (
          <table className="ct-table">
            <thead><tr>{heads.map((h, i) => <th key={h} className={i ? "text-right" : ""}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={String(r[0])}>{r.map((c, i) => <td key={i} className={i ? "text-right tabular-nums" : ""}>{c}</td>)}</tr>)}</tbody>
          </table>
        )}
      </Card>
      <Card title="E-resources opened" right={<CsvButton filename={`library-eresources-${rep.from}-to-${rep.to}.csv`} headers={["E-resource", "Kind", "Provider", "Openings"]}
        rows={rep.resources.map((r) => [r.title ?? "(removed)", r.kind ? KIND_LABEL[r.kind] ?? r.kind : "", r.provider, r.n])} />}>
        {rep.resources.length === 0 ? <p className="ct-meta">No e-resource was opened in this period.</p> : (
          <table className="ct-table">
            <thead><tr><th>E-resource</th><th>Kind</th><th>Provider</th><th className="text-right">Openings</th></tr></thead>
            <tbody>{rep.resources.map((r) => (
              <tr key={r.id}><td>{r.title ?? "(removed)"}</td><td>{r.kind ? KIND_LABEL[r.kind] ?? r.kind : ""}</td><td>{r.provider}</td><td className="text-right tabular-nums">{r.n}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
