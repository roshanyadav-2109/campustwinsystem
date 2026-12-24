import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getChart, getContacts, getFacultyDirectory, getFacultyDirectoryEnabled, getInstitutionOffice, getMyCard } from "@/lib/data/contacts";
import { FacultyDirectory } from "@/components/contacts/faculty-directory";
import { ContactsChart } from "@/components/contacts/contacts-chart";
import { MyCardEditor } from "@/components/contacts/my-card-editor";
import { HierarchyChart } from "@/components/contacts/hierarchy-chart";
import { FactBlocks } from "@/components/student/record-list";
import { Everyone, Faculty, ForYou } from "@/components/contacts/family-contacts";
import { PageHead, Tabs } from "@/ui/parts";
import Link from "@/components/ui/hover-link";

// "Who to contact": who handles what at the institution and how to reach them (0266). Everyone signed in can open it;
// the database decides what each person sees (a student or parent sees only their own chain).
export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = (await getSession())!;
  const view = (await searchParams).view;
  const he = !!session.school.higherEd;
  const faculty = he && view === "faculty";
  const chart = view === "chart";
  const [contacts, nodes, office, card, facultyRows, dirOn] = await Promise.all([
    chart || faculty ? Promise.resolve([]) : getContacts(session).catch(() => []),
    chart ? getChart(session).catch(() => []) : Promise.resolve([]),
    getInstitutionOffice().catch(() => null),
    session.staffId ? getMyCard().catch(() => null) : Promise.resolve(null),
    faculty ? getFacultyDirectory().catch(() => []) : Promise.resolve([]),
    he ? getFacultyDirectoryEnabled().catch(() => false) : Promise.resolve(false),
  ]);
  const tabs: readonly (readonly [string, string])[] = he && (session.staffId || dirOn)
    ? [["", "For you"], ["faculty", "Faculty directory"], ["chart", "Hierarchy chart"]] : [["", "For you"], ["chart", "Hierarchy chart"]];
  if (session.role === "student" || session.role === "guardian") {
    const line = office?.phone ?? null;
    const views = [["", "For you"], ...(he && dirOn ? [["faculty", "Faculty directory"]] : []), ["chart", "The whole institution"]];
    return (
      <div>
        <PageHead title="Who to contact" />
        {(office?.phone || office?.email) && (
          <FactBlocks facts={[["Institution office", office.phone && <a key="p" href={`tel:${office.phone.replace(/[^0-9+]/g, "")}`} className="underline underline-offset-3">{office.phone}</a>],
            ["Office email", office.email && <a key="e" href={`mailto:${office.email}`} className="underline underline-offset-3">{office.email}</a>]]} />
        )}
        <Tabs label="Who to contact" items={views.map(([v, label]) => ({ href: v ? `/dashboard/contacts?view=${v}` : "/dashboard/contacts", label, active: v === (chart ? "chart" : faculty ? "faculty" : "") }))} />
        {chart ? <Everyone nodes={nodes} office={line} /> : faculty ? <Faculty rows={facultyRows} enabled={dirOn} office={line} /> : <ForYou contacts={contacts} office={line} />}
      </div>
    );
  }
  const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;
  return (
    <div>
      <PageHeader title="Who to contact" />
      {office?.phone && (
        <p className="mb-4 text-[13px] text-ink-700">
          Institution office: <a href={tel(office.phone)} className="text-[#2a5ee0] hover:underline">{office.phone}</a>
          {office.email ? <> <a href={`mailto:${office.email}`} className="text-[#2a5ee0] hover:underline">{office.email}</a></> : null}
        </p>
      )}
      <nav className="mb-5 flex flex-wrap gap-1.5 border-b border-hair pb-3" aria-label="Who to contact">
        {tabs.map(([v, label]) => {
          const on = v === "chart" ? chart : v === "faculty" ? faculty : !chart && !faculty;
          return (
            <Link key={label} prefetch={false} href={v ? `/dashboard/contacts?view=${v}` : "/dashboard/contacts"} aria-current={on ? "page" : undefined}
              className={`rounded-sm border px-3.5 py-2 text-[14px] font-medium transition-colors ${on ? "border-[#2a5ee0] bg-[#f4f5f5] font-semibold text-[#2a5ee0]" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]"}`}>
              {label}
            </Link>
          );
        })}
      </nav>
      {faculty
        ? <FacultyDirectory rows={facultyRows} enabled={dirOn} canSwitch={!!session.staffId && (session.isAdminScope || session.seesAll || session.navRole === "office")} student={!session.staffId} />
        : chart
        ? <HierarchyChart nodes={nodes} institution={session.school.name} office={office?.phone ?? null} />
        : contacts.length ? <ContactsChart contacts={contacts} /> : <p className="text-[13px] text-ink-500">No one is listed yet. Contact the institution office.</p>}
      {card && !chart && !faculty && (
        <div id="my-card" className="mt-8">
          <Card>
            <CardHeader title="My contact card" />
            <CardBody><MyCardEditor card={card} higherEd={he} /></CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
