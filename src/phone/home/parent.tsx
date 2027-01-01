import type { Session } from "@/lib/session";
import { Btn, inr } from "@/ui/parts";
import { ChildSwitch } from "@/components/dashboards/parent/child-switch";
import { Bus, parentPage, readNeeds, Who, type ParentPage } from "@/components/dashboards/parent/parent-home";
import { Fold } from "./fold";
import { Sign, Waiting } from "./waiting";
import { picFor } from "./needs";
import { Home, News, Part } from "./parts";
import { Standing } from "./student";

const D = "/dashboard";

export async function ParentPhoneHome({ session }: { session: Session }) {
  const p = await parentPage(session);
  if (!p.child) return <Home name={session.fullName}><p>No child is linked to this account yet. Ask the {p.he ? "institution's" : "school"} office to link them.</p></Home>;
  const { child, c, can, to, due, online, he } = p, first = child.name.split(/\s+/)[0];
  const today = child.attendance === "present" ? "Present" : child.attendance === "absent" ? "Absent" : child.attendance === "late" ? "Late" : "Not marked yet";
  return (
    <Home name={session.fullName} links={p.links} actions={<>
      {can(`${D}/new-request`) && <Btn href={`${D}/new-request`}>New request</Btn>}
      {due > 0 && online ? <Btn kind="primary" icon="receipt" href={to("fees")}>Pay fees</Btn> : !he && can(`${D}/leave`) && <Btn kind="primary" icon="calendar-minus" href={`${D}/leave`}>Apply leave</Btn>}
    </>}>
      <ChildSwitch kids={p.kids} shown={child.id} />
      <div className="ph-now" key={`n${child.id}`}><small>Attendance today</small><b data-at={child.attendance ?? undefined}>{today}</b>{p.kids.length === 1 && <span>{[child.name, child.section].filter(Boolean).join(", ")}</span>}</div>
      <Part key={`w${child.id}`}><ChildNeeds p={p} /></Part>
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
  const due = p.due ?? 0;
  // the long sentence of the wide home as a card's two lines
  const say: Record<string, [title: string, line: string, act: string]> = {
    fees: ["Fees", `${inr(due)} due`, "Pay"], reason: ["Absence", "No reason given", "Explain"], today: ["Attendance", "Marked absent today", "View"], late: [p.he ? "Assignments" : "Homework", "Not handed in", "Open"],
  };
  return <Waiting title="Needs you" jobs={needs.map((n) => {
    const [title, line, act] = say[n.key] ?? ["Attendance", n.text.replace(/^Attendance /, "").replace(/^./, (x) => x.toUpperCase()), "View"];
    return { key: n.key, lead: <Sign pic={picFor(n.key, n.href)} />, title, line, when: n.when ? { text: n.when, tone: n.mark === "plain" ? undefined : "bad" } : n.key === "late" ? { text: "Overdue", tone: "bad" } : null, act, href: n.href };
  })} />;
}
