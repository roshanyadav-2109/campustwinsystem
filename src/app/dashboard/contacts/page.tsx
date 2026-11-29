import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getChart, getContacts, getInstitutionOffice, getMyCard } from "@/lib/data/contacts";
import { ContactsChart } from "@/components/contacts/contacts-chart";
import { MyCardEditor } from "@/components/contacts/my-card-editor";
import { HierarchyChart } from "@/components/contacts/hierarchy-chart";
import Link from "@/components/ui/hover-link";

// "Who to contact": who handles what at the institution and how to reach them (0266). Everyone signed in can open it;
// the database decides what each person sees (a student or parent sees only their own chain).
export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = (await getSession())!;
  const chart = (await searchParams).view === "chart";
  const [contacts, nodes, office, card] = await Promise.all([
    chart ? Promise.resolve([]) : getContacts(session).catch(() => []),
    chart ? getChart(session).catch(() => []) : Promise.resolve([]),
    getInstitutionOffice().catch(() => null),
    session.staffId ? getMyCard().catch(() => null) : Promise.resolve(null),
  ]);
  const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;
  return (
    <div>
      <PageHeader title="Who to contact" description={session.staffId ? "Everyone at the institution and what they handle." : "The people who look after you, and what each of them handles."} />
      {office?.phone && (
        <p className="mb-4 text-[13px] text-ink-700">
          Institution office: <a href={tel(office.phone)} className="text-[#0F6CBD] hover:underline">{office.phone}</a>
          {office.email ? <> · <a href={`mailto:${office.email}`} className="text-[#0F6CBD] hover:underline">{office.email}</a></> : null}
        </p>
      )}
      <nav className="mb-5 flex flex-wrap gap-1.5 border-b border-hair pb-3" aria-label="Who to contact">
        {([["", "For you"], ["chart", "Hierarchy chart"]] as const).map(([v, label]) => {
          const on = (v === "chart") === chart;
          return (
            <Link key={label} prefetch={false} href={v ? "/dashboard/contacts?view=chart" : "/dashboard/contacts"} aria-current={on ? "page" : undefined}
              className={`rounded-sm border px-3.5 py-2 text-[14px] font-medium transition-colors ${on ? "border-[#0F6CBD] bg-[#EBF3FC] font-semibold text-[#0F6CBD]" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]"}`}>
              {label}
            </Link>
          );
        })}
      </nav>
      {chart
        ? <HierarchyChart nodes={nodes} institution={session.school.name} office={office?.phone ?? null} />
        : contacts.length ? <ContactsChart contacts={contacts} /> : <p className="text-[13px] text-ink-500">No one is listed yet. Contact the institution office.</p>}
      {card && !chart && (
        <div id="my-card" className="mt-8">
          <Card>
            <CardHeader title="My contact card" />
            <CardBody><MyCardEditor card={card} /></CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
