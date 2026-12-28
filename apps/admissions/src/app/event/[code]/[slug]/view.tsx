import { fmtWhen } from "@/lib/format";
import { Section } from "@/components/ui";
import { PortalFrame } from "@/app/apply/[code]/portal-frame";
import { RegisterForm } from "./form";

const KIND: Record<string, string> = { webinar: "Webinar", campus_visit: "Campus visit", open_day: "Open day", fair: "Education fair", other: "Event" };
export type Pub = { title: string; kind: string; about: string | null; starts_at: string; ends_at: string | null; venue: string | null; online: boolean; open: boolean; institution: string; consent_text: string; programmes: { id: number; name: string }[] };

export function EventView({ code, slug, e, utm }: { code: string; slug: string; e: Pub; utm: Record<string, string> }) {
  const place = e.venue ?? (e.online ? "Online" : null);
  return (
    <PortalFrame name={e.institution}>
      <div className="mb-5 text-center">
        <p className="text-[13px] font-medium text-[#1f6fd6]">{KIND[e.kind] ?? "Event"}</p>
        <h1 className="mt-1 text-[22px] font-semibold leading-8 tracking-[-0.02em]">{e.title}</h1>
        <p className="mt-1 text-[14.5px] font-medium">{fmtWhen(e.starts_at)}</p>
        {place && <p className="text-[14.5px] text-cx-text-2">{place}</p>}
        {e.about && <p className="mt-3 whitespace-pre-wrap text-[14px] leading-6 text-cx-text-2">{e.about}</p>}
      </div>
      {e.open ? <RegisterForm code={code} slug={slug} programmes={e.programmes} consent={e.consent_text} utm={utm} />
        : <Section><p className="py-4 text-center text-[15px]">Registration is closed.</p></Section>}
    </PortalFrame>
  );
}
