import { Card as CtCard, Face } from "@/ui/parts";
import { Icon } from "@/components/console/icons";
import type { Session } from "@/lib/session";
import { getContacts, getInstitutionOffice, topContacts, type Contact } from "@/lib/data/contacts";

const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;

// One person: role, what they handle, name, and only the details they chose to show.
export function ContactLine({ c }: { c: Contact }) {
  const where = [c.unit, c.campus].filter(Boolean).join(" ");
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-ink-900">{c.role}{where ? <span className="font-normal text-ink-500"> {where}</span> : null}</div>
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

// The "Who to contact" card at the foot of every dashboard (owner rules, 4 Dec): one compact tile per person
// (portrait, name, role) with call and email buttons; what they handle is the tile's hover text, not a sentence.
export async function WhoToContactCard({ session }: { session: Session }) {
  const [all, office] = await Promise.all([getContacts(session).catch(() => [] as Contact[]), getInstitutionOffice().catch(() => null)]);
  const top = topContacts(all, !!session.staffId);
  if (!top.length && !office?.phone) return null;
  return (
    <section className="mt-5" aria-label="Who to contact">
      <CtCard title="Who to contact" href="/dashboard/contacts" className="w-full">
        {top.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {top.map((c, i) => (
              <li key={`${c.role}-${c.staff_id}-${i}`} className="ct-person" title={c.handles ?? undefined}>
                <Face name={c.person} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-[var(--ct-text)]">{c.person}</span>
                  <span className="block truncate text-[13px] text-[var(--ct-muted)]">{c.role}</span>
                </span>
                <span className="flex shrink-0 gap-1">
                  {c.work_phone && <a href={tel(c.work_phone)} className="ct-icon-btn ct-icon-btn-solid" aria-label={`Call ${c.person}, ${c.work_phone}`} title={c.work_phone}><Icon name="phone" size={16} /></a>}
                  {c.work_email && <a href={`mailto:${c.work_email}`} className="ct-icon-btn ct-icon-btn-solid" aria-label={`Email ${c.person}, ${c.work_email}`} title={c.work_email}><Icon name="mail" size={16} /></a>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {office?.phone && (
          <div className={`${top.length ? "mt-4" : ""} flex items-center gap-3 text-[14px]`}>
            <span className="font-medium">Institution office</span>
            <a href={tel(office.phone)} className="ct-icon-btn ct-icon-btn-solid" aria-label={`Call the office, ${office.phone}`} title={office.phone}><Icon name="phone" size={16} /></a>
            {office.email && <a href={`mailto:${office.email}`} className="ct-icon-btn ct-icon-btn-solid" aria-label={`Email the office, ${office.email}`} title={office.email}><Icon name="mail" size={16} /></a>}
          </div>
        )}
      </CtCard>
    </section>
  );
}
