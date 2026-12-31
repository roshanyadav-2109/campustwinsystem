import type { Session } from "@/lib/session";
import { Btn } from "@/ui/parts";
import { ChildSwitch } from "@/components/dashboards/parent/child-switch";
import { Bus, parentPage, readNeeds, Who, type ParentPage } from "@/components/dashboards/parent/parent-home";
import { Fold } from "./fold";
import { Block, Home, News, Part, RowBtn, Tiles } from "./parts";
import Link from "@/components/ui/hover-link";
import { Standing } from "./student";

const D = "/dashboard";

export async function ParentPhoneHome({ session }: { session: Session }) {
  const p = await parentPage(session);
  if (!p.child) return <Home name={session.fullName}><p>No child is linked to this account yet. Ask the {p.he ? "institution's" : "school"} office to link them.</p></Home>;
  const { child, c, can, to, due, online, he } = p, first = child.name.split(/\s+/)[0];
  const today = child.attendance === "present" ? "Present today" : child.attendance === "absent" ? "Absent today" : child.attendance === "late" ? "Late today" : "Not marked today";
  return (
    <Home name={session.fullName} actions={<>
      {can(`${D}/new-request`) && <Btn href={`${D}/new-request`}>New request</Btn>}
      {due > 0 && online ? <Btn kind="primary" icon="receipt" href={to("fees")}>Pay fees</Btn> : !he && can(`${D}/leave`) && <Btn kind="primary" icon="calendar-minus" href={`${D}/leave`}>Apply leave</Btn>}
    </>}>
      <ChildSwitch kids={p.kids} shown={child.id} />
      <div className="ph-now" key={`n${child.id}`}><b>{today}</b><span>{[p.kids.length === 1 ? child.name : null, child.section, child.roll ? `Roll ${child.roll}` : null].filter(Boolean).join(", ")}</span></div>
      <Part key={`w${child.id}`}><ChildNeeds p={p} /></Part>
      <Tiles links={p.links} />
      <Part h={104} key={`s${child.id}`}><Standing c={c} results={to(he ? "results" : "progress")} /></Part>
      <Part key={`b${child.id}`}><Bus id={child.id} /></Part>
      <Part h={180}><News /></Part>
      <Fold title={`About ${first}`}>
        <Who child={child} alone={p.kids.length === 1} he={he} />
        {!he && can(`${D}/health`) && <Btn href={to("health")}>Health</Btn>}
      </Fold>
    </Home>
  );
}

async function ChildNeeds({ p }: { p: ParentPage }) {
  const { needs } = await readNeeds(p.c!, p.child!, p.due ?? 0, p.by ?? null);
  if (!needs.length) return null;
  const act: Record<string, string> = { fees: "Pay", reason: "Explain", late: "Open" };
  return (
    <Block title="Needs you">
      <ul className="ph-rows">{needs.map((n) => (
        <li key={n.key}><Link prefetch={false} href={n.href}><span><b>{n.text}</b>{n.when && <small data-bad={n.mark === "plain" ? undefined : ""}>{n.when}</small>}</span><RowBtn>{act[n.key] ?? "View"}</RowBtn></Link></li>
      ))}</ul>
    </Block>
  );
}
