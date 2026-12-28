import { fmtWhen } from "@/lib/format";
import { APP_STATUS, type PortalMe, type PortalPublic } from "@/lib/portal";
import { btnGhost, Chip } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import { PhoneFrame } from "@/phone/public/frame";
import { Done, Steps } from "@/app/apply/[code]/portal-frame";
import { programmes, stepsOf, TONE, type UpcomingEvent } from "@/app/apply/[code]/views";
import { signOut } from "@/app/apply/[code]/actions";

const Tile = ({ d }: { d: string }) => <span aria-hidden="true" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-[#e8f2fe]"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2784ee" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={d} /></svg></span>;
const FORM = "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5", DAY = "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4";
const Go = ({ children }: { children: string }) => <span className="rounded-md bg-[#1f74dd] px-3.5 py-2 text-[13px] font-medium text-white">{children}</span>;

/** My applications on a phone. */
export function PhoneApplyHome({ code, pub, me, sent, events }: { code: string; pub: PortalPublic; me: PortalMe; sent?: string; events: UpcomingEvent[] }) {
  const started = new Set(me.applications.map((a) => a.form_id));
  const fresh = pub.forms.filter((f) => !started.has(f.id));
  return (
    <PhoneFrame name={pub.name} signOut={<form action={signOut}><input type="hidden" name="code" value={code} /><button className={btnGhost}>Sign out</button></form>}>
      {sent && <Done title="Application sent"><p>{sent}</p></Done>}
      {me.applications.map((a) => {
        const { open, live, feeDue, steps } = stepsOf(a);
        return (
          <PhoneGroup key={a.id}>
            <PhoneRow href={`/apply/${code}/form/${a.form_id}`} mark={<Tile d={FORM} />} name={a.form} small={<span>{a.programme ?? a.app_no}</span>} end={<Chip tone={TONE[a.status] ?? "off"}>{a.status === "draft" ? "Draft" : a.status === "returned" ? "Returned" : APP_STATUS[a.status] ?? a.status}</Chip>} />
            {live && <li className="px-2 py-3.5"><Steps items={steps} /></li>}
            {a.review_note && <li className="bg-[#fff1f3] px-4 py-3 text-[14px] text-cx-bad">{a.review_note}</li>}
            {!!a.docs_returned && live && <PhoneRow href={`/apply/${code}/form/${a.form_id}`} mark={<span />} name={`${a.docs_returned} ${a.docs_returned === 1 ? "document" : "documents"} returned`} end={<Go>Upload</Go>} />}
            {feeDue && <PhoneRow href={`/apply/${code}/form/${a.form_id}`} mark={<span />} name={`Fee ₹${a.fee_due!.toLocaleString("en-IN")}`} end={<Go>Pay</Go>} />}
            {open && <li className="p-3"><a href={`/apply/${code}/form/${a.form_id}`} className="flex h-11 items-center justify-center rounded-md bg-[#1f74dd] text-[15px] font-medium text-white">Continue</a></li>}
          </PhoneGroup>
        );
      })}
      {fresh.length > 0 && (
        <PhoneGroup title="Start an application">
          {fresh.map((f) => <PhoneRow key={f.id} href={`/apply/${code}/form/${f.id}`} mark={<Tile d={FORM} />} name={f.name} small={<span>{programmes(f.programmes)}</span>} end={<Go>Start</Go>} />)}
        </PhoneGroup>
      )}
      {!me.applications.length && !fresh.length && <p className="text-center text-[14px] text-cx-muted">No application form is open.</p>}
      {events.length > 0 && (
        <PhoneGroup title="Webinars and visits">
          {events.map((e) => <PhoneRow key={e.slug} href={`/event/${code}/${e.slug}`} mark={<Tile d={DAY} />} name={e.title} small={<span>{fmtWhen(e.starts_at)}</span>} />)}
        </PhoneGroup>
      )}
      <p className="break-words text-center text-[12.5px] text-cx-muted">{me.email}</p>
    </PhoneFrame>
  );
}
