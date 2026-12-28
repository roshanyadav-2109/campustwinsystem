import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { EventView, type Pub } from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Event registration", robots: { index: false } };

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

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
    <EventView code={code} slug={slug} e={e} utm={utm} />
  );
}
