import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getContacts, getInstitutionOffice, getMyCard } from "@/lib/data/contacts";
import { ContactsChart } from "@/components/contacts/contacts-chart";
import { MyCardEditor } from "@/components/contacts/my-card-editor";

// "Who to contact": who handles what at the institution and how to reach them (0266). Everyone signed in can open it;
// the database decides what each person sees (a student or parent sees only their own chain).
export default async function ContactsPage() {
  const session = (await getSession())!;
  const [contacts, office, card] = await Promise.all([
    getContacts(session).catch(() => []),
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
      {contacts.length ? <ContactsChart contacts={contacts} /> : <p className="text-[13px] text-ink-500">No one is listed yet. Contact the institution office.</p>}
      {card && (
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
