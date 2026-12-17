import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { fmtWhen } from "@/lib/format";
import { RegisterForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Event registration", robots: { index: false } };

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
const KIND: Record<string, string> = { webinar: "Webinar", campus_visit: "Campus visit", open_day: "Open day", fair: "Education fair", other: "Event" };
type Pub = { title: string; kind: string; about: string | null; starts_at: string; ends_at: string | null; venue: string | null; online: boolean; open: boolean; institution: string; consent_text: string; programmes: { id: number; name: string }[] };

// One event's public registration page (1055): /event/<institution code>/<event code>[?utm_...]. No sign-in.
export default async function EventPage({ params, searchParams }: { params: Promise<{ code: string; slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { code, slug } = await params;
  if (!/^[a-z0-9]{6,20}$/.test(code) || !/^[a-f0-9]{10}$/.test(slug)) notFound();
  const sp = await searchParams;
  const { data } = await serviceClient("adm").rpc("event_public", { p_code: code, p_slug: slug });
  const e = data as Pub | null;
  if (!e) notFound();
  const utm: Record<string, string> = {};
  for (const k of UTM) { const v = sp[k]; if (typeof v === "string" && v) utm[k] = v.slice(0, 120); }
  return (
    <div className="min-h-dvh bg-cx-side">
      <main className="mx-auto w-full max-w-[560px] px-4 py-10">
        <p className="text-[13px] text-cx-muted">{e.institution} · {KIND[e.kind] ?? "Event"}</p>
        <h1 className="text-[24px] font-semibold leading-8 text-cx-text">{e.title}</h1>
        <p className="mt-1 text-[14px] text-cx-text-2">{fmtWhen(e.starts_at)}{e.venue ? ` · ${e.venue}` : e.online ? " · Online" : ""}</p>
        {e.about && <p className="mt-3 whitespace-pre-wrap text-[14px] leading-6 text-cx-text-2">{e.about}</p>}
        <div className="mt-6">{e.open ? <RegisterForm code={code} slug={slug} programmes={e.programmes} consent={e.consent_text} utm={utm} />
          : <p className="rounded-[10px] border border-cx-line bg-cx-card p-6 text-[14px] text-cx-text-2">Registration for this event is closed.</p>}</div>
        <p className="mt-6 text-center text-[12px] text-cx-faint">Eternity Admissions</p>
      </main>
    </div>
  );
}
