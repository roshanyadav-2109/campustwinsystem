import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { Session } from "@/lib/session";
import { getContacts, getInstitutionOffice, topContacts, type Contact } from "@/lib/data/contacts";

const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;

// One person: role, what they handle, name, and only the details they chose to show.
export function ContactLine({ c }: { c: Contact }) {
  const where = [c.unit, c.campus].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-ink-900">{c.role}{where ? <span className="font-normal text-ink-500"> · {where}</span> : null}</div>
      <div className="text-[12.5px] text-ink-500">{c.handles}</div>
      <div className="mt-0.5 text-[13px] text-ink-900">{c.person}</div>
      {(c.work_email || c.work_phone) && (
        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
          {c.work_phone && <a href={tel(c.work_phone)} className="text-[#2a5ee0] hover:underline">{c.work_phone}</a>}
          {c.work_email && <a href={`mailto:${c.work_email}`} className="break-all text-[#2a5ee0] hover:underline">{c.work_email}</a>}
        </div>
      )}
    </div>
  );
}

// The compact "Who to contact" card at the foot of every dashboard: the few people that matter most to this person.
export async function WhoToContactCard({ session }: { session: Session }) {
  const [all, office] = await Promise.all([getContacts(session).catch(() => [] as Contact[]), getInstitutionOffice().catch(() => null)]);
  const top = topContacts(all, !!session.staffId);
  if (!top.length && !office?.phone) return null;
  return (
    <section className="mt-6" aria-label="Who to contact">
      <Card>
        <CardHeader title="Who to contact" action={<span className="flex gap-3"><Link href="/dashboard/contacts?view=chart" className="text-[13px] font-medium text-[#2a5ee0] hover:underline">See the full chart</Link><Link href="/dashboard/contacts" className="text-[13px] font-medium text-[#2a5ee0] hover:underline">See all</Link></span>} />
        <CardBody>
          {top.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {top.map((c, i) => <li key={`${c.role}-${c.staff_id}-${i}`}><ContactLine c={c} /></li>)}
            </ul>
          )}
          {office?.phone && (
            <p className={`${top.length ? "mt-4 border-t border-hair pt-3" : ""} text-[12.5px] text-ink-500`}>
              Institution office: <a href={tel(office.phone)} className="text-[#2a5ee0] hover:underline">{office.phone}</a>
              {office.email ? <> · <a href={`mailto:${office.email}`} className="text-[#2a5ee0] hover:underline">{office.email}</a></> : null}
            </p>
          )}
        </CardBody>
      </Card>
    </section>
  );
}
