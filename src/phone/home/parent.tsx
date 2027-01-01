import type { Session } from "@/lib/session";
import { Btn } from "@/ui/parts";
import { ChildSwitch } from "@/components/dashboards/parent/child-switch";
import { Bus, parentPage, readNeeds, Who, type ParentPage } from "@/components/dashboards/parent/parent-home";
import { Fold } from "./fold";
import { Home, Jobs, News, Part, Sign, Tiles } from "./parts";
import type { IconName } from "@/ui/icon";
import { Standing } from "./student";

const D = "/dashboard";

export async function ParentPhoneHome({ session }: { session: Session }) {
  const p = await parentPage(session);
  if (!p.child) return <Home name={session.fullName}><p>No child is linked to this account yet. Ask the {p.he ? "institution's" : "school"} office to link them.</p></Home>;
  const { child, c, can, to, due, online, he } = p, first = child.name.split(/\s+/)[0];
  const today = child.attendance === "present" ? "Present today" : child.attendance === "absent" ? "Absent today" : child.attendance === "late" ? "Late today" : "Not marked today";
  return (
    <Home name={session.fullName} links={p.links} actions={<>
      {can(`${D}/new-request`) && <Btn href={`${D}/new-request`}>New request</Btn>}
      {due > 0 && online ? <Btn kind="primary" icon="receipt" href={to("fees")}>Pay fees</Btn> : !he && can(`${D}/leave`) && <Btn kind="primary" icon="calendar-minus" href={`${D}/leave`}>Apply leave</Btn>}
    </>}>
      <ChildSwitch kids={p.kids} shown={child.id} />
      <div className="ph-now" key={`n${child.id}`}><b>{today}</b>{p.kids.length === 1 && <span>{[child.name, child.section].filter(Boolean).join(", ")}</span>}</div>
      <Part key={`w${child.id}`}><ChildNeeds p={p} /></Part>
      <Part h={104} key={`s${child.id}`}><Standing c={c} results={to(he ? "results" : "progress")} /></Part>
      <Tiles links={p.links} />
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
  const act: Record<string, string> = { fees: "Pay", reason: "Explain", late: "Open" }, sign: Record<string, IconName> = { fees: "fees", late: "notebook" };
  return <Jobs title="Needs you" jobs={needs.map((n) => ({ key: n.key, lead: <Sign name={sign[n.key] ?? "attendance"} bad={n.mark !== "plain"} />, title: n.text, when: n.when ? { text: n.when, tone: n.mark === "plain" ? undefined : "bad" } : undefined, act: act[n.key] ?? "View", href: n.href }))} />;
}
