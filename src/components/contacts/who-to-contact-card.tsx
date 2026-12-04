import { Card as CtCard, Face } from "@/ui/parts";
import { Icon } from "@/components/console/icons";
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
// Small marks so people know which app opens (drawn simply; the click opens that app's compose window).
function MailMark({ app }: { app: MailApp }) {
  if (app === "gmail") return (
    <svg width="18" height="14" viewBox="0 0 24 18" aria-hidden>
      <path d="M1.6 18H5.5V8.6L0 4.5V16.4C0 17.3.7 18 1.6 18Z" fill="#4285F4" /><path d="M18.5 18H22.4C23.3 18 24 17.3 24 16.4V4.5L18.5 8.6Z" fill="#34A853" />
      <path d="M18.5 1.5V8.6L24 4.5V2.3C24 .3 21.7-.8 20.1.4Z" fill="#FBBC04" /><path d="M5.5 8.6V1.5L12 6.4 18.5 1.5V8.6L12 13.5Z" fill="#EA4335" />
      <path d="M0 2.3V4.5L5.5 8.6V1.5L3.9.4C2.3-.8 0 .3 0 2.3Z" fill="#C5221F" />
    </svg>
  );
  if (app === "outlook") return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <rect x="9" y="4" width="14" height="16" rx="2" fill="#28A8EA" /><path d="M9 8L16 13L23 8V18C23 19.1 22.1 20 21 20H11C9.9 20 9 19.1 9 18Z" fill="#0078D4" />
      <rect x="1" y="6" width="12" height="12" rx="2" fill="#0F5FB4" /><ellipse cx="7" cy="12" rx="3" ry="3.4" fill="none" stroke="#fff" strokeWidth="1.8" />
    </svg>
  );
  return <Icon name="mail" size={16} />;
}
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
  const app = await institutionMailApp(session.schoolId).catch(() => "mail" as MailApp);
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
                  {c.work_phone && <a href={tel(c.work_phone)} className="ct-icon-btn" aria-label={`Call ${c.person}, ${c.work_phone}`} title={c.work_phone}><Icon name="phone" size={18} /></a>}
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
            <a href={tel(office.phone)} className="ct-icon-btn" aria-label={`Call the office, ${office.phone}`} title={office.phone}><Icon name="phone" size={18} /></a>
            {office.email && (() => { const a = mailAppFor(office.email, app); return (
              <a href={mailHref(a, office.email)} target={a === "mail" ? undefined : "_blank"} rel="noopener" className="ct-icon-btn" aria-label={`Email the office, ${office.email}`} title={office.email}><MailMark app={a} /></a>
            ); })()}
          </div>
        )}
      </CtCard>
    </section>
  );
}
