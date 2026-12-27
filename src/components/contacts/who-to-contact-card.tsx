import { Card as CtCard, Face } from "@/ui/parts";
import { showPhone, telHref } from "@/lib/phone";
import { Phone } from "@/ui/phone";
import { Icon } from "@/ui/icon";
import { createClient } from "@/lib/supabase/server";

// Mail opens in the app people at this institution actually use (owner, 4 Dec): the address's own domain first
// (gmail.com, outlook.com...), then the institution's sign-in choice (Google or Microsoft), then how the viewer signed in.
type MailApp = "gmail" | "outlook" | "mail";
const GMAIL = ["gmail.com", "googlemail.com"], OUTLOOK = ["outlook.com", "hotmail.com", "live.com", "msn.com"];
function mailAppFor(email: string, fallback: MailApp): MailApp {
  const d = email.split("@")[1]?.toLowerCase() ?? "";
  return GMAIL.includes(d) ? "gmail" : OUTLOOK.includes(d) ? "outlook" : fallback;
}
const mailHref = (app: MailApp, to: string) =>
  app === "gmail" ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}`
  : app === "outlook" ? `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent(to)}`
  : `mailto:${to}`;
async function institutionMailApp(schoolId: number): Promise<MailApp> {
  const supabase = await createClient();
  const [{ data: school }, { data: auth }] = await Promise.all([
    supabase.from("school").select("sign_in_methods").eq("id", schoolId).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  const m = ((school as { sign_in_methods?: string[] } | null)?.sign_in_methods) ?? [];
  if (m.includes("google") && !m.includes("microsoft")) return "gmail";
  if (m.includes("microsoft") && !m.includes("google")) return "outlook";
  const p = (auth.user?.app_metadata as { provider?: string } | undefined)?.provider;
  return p === "google" ? "gmail" : p === "azure" ? "outlook" : "mail";
}
// The real Gmail and Outlook logos (official artwork, public/brand/mail-*.svg) so people know which app opens.
function MailMark({ app }: { app: MailApp }) {
  // eslint-disable-next-line @next/next/no-img-element -- tiny static logo
  if (app === "gmail") return <img src="/brand/mail-gmail.svg" alt="" width={20} height={15} />;
  // eslint-disable-next-line @next/next/no-img-element -- tiny static logo
  if (app === "outlook") return <img src="/brand/mail-outlook.svg" alt="" width={20} height={19} />;
  return <Icon name="mail" size={18} />;
}
import type { Session } from "@/lib/session";
import { getContacts, getInstitutionOffice, topContacts, type Contact } from "@/lib/data/contacts";
import { StaffFace, StaffName } from "@/ui/student-name";

const tel = telHref;

// One person: role, what they handle, name, and only the details they chose to show.
export function ContactLine({ c }: { c: Contact }) {
  const where = [c.unit, c.campus].filter(Boolean).join(" ");
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-ink-900">{c.role}{where ? <span className="font-normal text-ink-500"> {where}</span> : null}</div>
      <div className="text-[12.5px] text-ink-500">{c.handles}</div>
      <div className="mt-0.5 text-[13px] text-ink-900">{c.staff_id ? <StaffName id={c.staff_id} name={c.person} size={24} /> : c.person}</div>
      {(c.work_email || c.work_phone) && (
        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
          {c.work_phone && <Phone value={c.work_phone} />}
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
  const app = await institutionMailApp(session.schoolId).catch(() => "mail" as MailApp);
  return (
    <section className="mt-5" aria-label="Who to contact">
      <CtCard title="Who to contact" href="/dashboard/contacts" className="w-full">
        {top.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {top.map((c, i) => (
              <li key={`${c.role}-${c.staff_id}-${i}`} className="ct-person" title={c.handles ?? undefined}>
                {c.staff_id ? <StaffFace id={c.staff_id} name={c.person} size={44} /> : <Face name={c.person} gender={c.gender} size={44} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-[var(--ct-text)]">{c.person}</span>
                  <span className="block truncate text-[13px] text-[var(--ct-muted)]">{c.role}</span>
                </span>
                <span className="flex shrink-0 gap-1">
                  {c.work_phone && <a href={tel(c.work_phone)} className="ct-icon-btn" aria-label={`Call ${c.person}, ${c.work_phone}`} title={showPhone(c.work_phone)}><Icon name="phone" size={18} /></a>}
                  {c.work_email && (() => { const a = mailAppFor(c.work_email, app); return (
                    <a href={mailHref(a, c.work_email)} target={a === "mail" ? undefined : "_blank"} rel="noopener" className="ct-icon-btn"
                      aria-label={`Email ${c.person}, ${c.work_email}${a === "gmail" ? ", opens Gmail" : a === "outlook" ? ", opens Outlook" : ""}`} title={c.work_email}><MailMark app={a} /></a>
                  ); })()}
                </span>
              </li>
            ))}
          </ul>
        )}
        {office?.phone && (
          <div className={`${top.length ? "mt-4" : ""} flex items-center gap-3 text-[14px]`}>
            <span className="font-medium">Institution office</span>
            <a href={tel(office.phone)} className="ct-icon-btn" aria-label={`Call the office, ${office.phone}`} title={showPhone(office.phone)}><Icon name="phone" size={18} /></a>
            {office.email && (() => { const a = mailAppFor(office.email, app); return (
              <a href={mailHref(a, office.email)} target={a === "mail" ? undefined : "_blank"} rel="noopener" className="ct-icon-btn" aria-label={`Email the office, ${office.email}`} title={office.email}><MailMark app={a} /></a>
            ); })()}
          </div>
        )}
      </CtCard>
    </section>
  );
}
