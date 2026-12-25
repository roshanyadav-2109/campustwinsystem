import { getSession } from "@/lib/session";
import { getChart, getContacts, getFacultyDirectory, getFacultyDirectoryEnabled, getInstitutionOffice, getMyCard, getTree } from "@/lib/data/contacts";
import { MyCardEditor } from "@/components/contacts/my-card-editor";
import { DirectorySwitch } from "@/components/contacts/staff-contacts";
import { FactBlocks, PanelButton } from "@/components/student/record-list";
import { Everyone, Faculty, ForYou } from "@/components/contacts/family-contacts";
import { PageHead, Tabs } from "@/ui/parts";
import { OrgChart } from "@/components/contacts/org-chart";
import { buildChain, buildOrgTree } from "@/lib/org-tree";

// a parent with more than one child sees one chart for each, under the child's name
const childCharts = (charts: ReturnType<typeof buildChain>, parent: boolean) =>
  charts.flatMap((c) => c.roots.map((r, i) => (parent && i === 0 && c.child ? { ...r, heading: c.child } : r)));

// "Who to contact": who handles what at the institution and how to reach them (0266). Everyone signed in can open it;
// the database decides what each person sees (a student or parent sees only their own chain).
export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = (await getSession())!;
  const view = (await searchParams).view;
  const he = !!session.school.higherEd;
  const faculty = he && view === "faculty";
  const tree = view === "tree";
  const chart = view === "chart";
  const staff = session.role !== "student" && session.role !== "guardian";
  const [contacts, nodes, office, card, facultyRows, dirOn, treeData] = await Promise.all([
    chart || faculty || (tree && staff) ? Promise.resolve([]) : getContacts(session).catch(() => []),
    chart ? getChart(session).catch(() => []) : Promise.resolve([]),
    getInstitutionOffice().catch(() => null),
    session.staffId ? getMyCard().catch(() => null) : Promise.resolve(null),
    faculty ? getFacultyDirectory().catch(() => []) : Promise.resolve([]),
    he ? getFacultyDirectoryEnabled().catch(() => false) : Promise.resolve(false),
    tree ? getTree(session).catch(() => null) : Promise.resolve(null),
  ]);
  const line = office?.phone ?? null;
  const views = [["", "For you"], ...(he && (dirOn || (staff && session.staffId)) ? [["faculty", "Faculty directory"]] : []), ["tree", "Hierarchy"], ["chart", "The whole institution"]];
  const canSwitch = staff && !!session.staffId && (session.isAdminScope || session.seesAll || session.navRole === "office");
  return (
    <div>
      <PageHead title="Who to contact">{staff && card && <PanelButton kind="secondary" icon="edit" label="My contact card"><MyCardEditor card={card} higherEd={he} /></PanelButton>}</PageHead>
      {(office?.phone || office?.email) && (
        <FactBlocks facts={[["Institution office", office.phone && <a key="p" href={`tel:${office.phone.replace(/[^0-9+]/g, "")}`} className="underline underline-offset-3">{office.phone}</a>],
          ["Office email", office.email && <a key="e" href={`mailto:${office.email}`} className="underline underline-offset-3">{office.email}</a>]]} />
      )}
      <Tabs label="Who to contact" items={views.map(([v, label]) => ({ href: v ? `/dashboard/contacts?view=${v}` : "/dashboard/contacts", label, active: v === (tree ? "tree" : chart ? "chart" : faculty ? "faculty" : "") }))} />
      {faculty && canSwitch && <DirectorySwitch enabled={dirOn} />}
      {tree ? (staff
        ? <OrgChart roots={treeData && !treeData.mine ? buildOrgTree(treeData) : []} />
        : <OrgChart roots={childCharts(buildChain(contacts, treeData), session.role === "guardian")} openAll />) : chart ? <Everyone nodes={nodes} office={line} /> : faculty ? <Faculty rows={facultyRows} enabled={dirOn || (staff && !!session.staffId)} office={line} /> : <ForYou contacts={contacts} office={line} />}
    </div>
  );
}
