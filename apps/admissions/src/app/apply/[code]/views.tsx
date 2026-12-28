import Link from "next/link";
import { fmtDate, fmtWhen } from "@/lib/format";
import { APP_STATUS, type PortalMe, type PortalPublic } from "@/lib/portal";
import { btnGhost, btnPrimary, Chip, Section, type Tone } from "@/components/ui";
import { PortalFrame, Done, Steps } from "./portal-frame";
import { SignIn } from "./sign-in";
import { signOut } from "./actions";

export type UpcomingEvent = { slug: string; title: string; kind: string; starts_at: string };
export const TONE: Record<string, Tone> = { draft: "off", submitted: "info", returned: "warn", under_review: "info", verified: "ok", rejected: "bad", withdrawn: "off" };
export const programmes = (p: { name: string }[]) => p.map((x) => x.name).join(", ");

/** How far one application has got, and what is waiting. */
export function stepsOf(a: PortalMe["applications"][number]) {
  const open = a.status === "draft" || a.status === "returned", filled = !open, live = a.status !== "withdrawn" && a.status !== "rejected";
  const feeDone = a.fee_status === "paid" || a.fee_status === "waived" || !a.fee_due;
  const steps: [string, boolean][] = [["Form", filled], ...(a.fee_due || a.fee_status === "paid" ? [["Fee", filled && feeDone] as [string, boolean]] : []), ["Documents", filled && !!a.docs_ok], ["Checked", a.status === "verified"]];
  return { open, filled, live, feeDue: filled && live && !feeDone, steps };
}

export function SignedOut({ code, pub }: { code: string; pub: PortalPublic }) {
  const contact = [pub.contact_email, pub.phone].filter(Boolean).join(", ") || null;
  return (
    <PortalFrame name={pub.name} title="Apply for admission">
      <Section><SignIn code={code} contact={contact} /></Section>
      <Section title="Open now" className="mt-4">
        {pub.forms.length ? (
          <ul className="divide-y divide-cx-line">
            {pub.forms.map((f) => (
              <li key={f.id} className="py-3 first:pt-0 last:pb-0"><p className="text-[14.5px] font-medium">{f.name}</p>
                <p className="text-[13px] text-cx-muted">{programmes(f.programmes)}</p>
                {f.closes_on && <p className="text-[13px] text-cx-muted">Closes {fmtDate(f.closes_on)}</p>}</li>
            ))}
          </ul>
        ) : <p className="text-[14px] text-cx-muted">No application form is open.</p>}
      </Section>
    </PortalFrame>
  );
}

export function Home({ code, pub, me, sent, events }: { code: string; pub: PortalPublic; me: PortalMe; sent?: string; events: UpcomingEvent[] }) {
  const started = new Set(me.applications.map((a) => a.form_id));
  const fresh = pub.forms.filter((f) => !started.has(f.id));
  return (
    <PortalFrame wide name={pub.name} signOut={
      <form action={signOut}><input type="hidden" name="code" value={code} /><button className={btnGhost}>Sign out</button></form>
    }>
      <div className="space-y-4">
        {sent && <Done title="Application sent"><p>{sent}</p></Done>}
        <p className="break-words text-center text-[13px] text-cx-muted">{me.email}</p>
        {me.applications.map((a) => {
          const { open, filled, live, feeDue, steps } = stepsOf(a);
          return (
            <Section key={a.id} title={a.form} right={<Chip tone={TONE[a.status] ?? "off"}>{APP_STATUS[a.status] ?? a.status}</Chip>}>
              {(a.programme || a.app_no) && <p className="mb-3 flex flex-wrap justify-between gap-x-4 text-[13.5px] text-cx-text-2"><span>{a.programme}</span><span className="text-cx-muted">{a.app_no}</span></p>}
              {a.review_note && <p className="mb-3 rounded-lg bg-[#fff1f3] px-4 py-3 text-[14px] text-cx-bad">{a.review_note}</p>}
              {live && <Steps items={steps} />}
              {filled && live && (feeDue || !!a.docs_returned) && (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {feeDue && <Chip tone="warn">Fee ₹{a.fee_due!.toLocaleString("en-IN")} to pay</Chip>}
                  {!!a.docs_returned && <Chip tone="bad">{a.docs_returned} {a.docs_returned === 1 ? "document" : "documents"} returned</Chip>}
                </div>
              )}
              <Link href={`/apply/${code}/form/${a.form_id}`} className={`${open || feeDue ? btnPrimary : btnGhost} mt-4 !h-11 w-full !text-[15px]`}>{open ? "Continue" : "View"}</Link>
            </Section>
          );
        })}
        {fresh.length > 0 && (
          <Section title="Start an application">
            <div className="divide-y divide-cx-line">
              {fresh.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0"><p className="text-[14.5px] font-medium">{f.name}</p><p className="text-[13px] text-cx-muted">{programmes(f.programmes)}</p></div>
                  <Link href={`/apply/${code}/form/${f.id}`} className={`${btnPrimary} !h-11 !px-5`}>Start</Link>
                </div>
              ))}
            </div>
          </Section>
        )}
        {!me.applications.length && !fresh.length && <p className="text-center text-[14px] text-cx-muted">No application form is open.</p>}
        {events.length > 0 && (
          <Section title="Webinars and campus visits">
            <div className="divide-y divide-cx-line">
              {events.map((e) => (
                <div key={e.slug} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0"><p className="text-[14.5px] font-medium">{e.title}</p><p className="text-[13px] text-cx-muted">{fmtWhen(e.starts_at)}</p></div>
                  <Link href={`/event/${code}/${e.slug}`} className={`${btnGhost} !h-11`}>Register</Link>
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>
    </PortalFrame>
  );
}
