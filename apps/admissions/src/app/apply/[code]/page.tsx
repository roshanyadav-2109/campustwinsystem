import { notFound } from "next/navigation";
import { CODE_RE, portalRpc, portalToken, type PortalMe, type PortalPublic } from "@/lib/portal";
import { Home, SignedOut, type UpcomingEvent } from "./views";
import { onPhone } from "@/phone/on-phone";
import { PhoneApplyHome } from "@/phone/public/apply-home";

export const dynamic = "force-dynamic";
export const metadata = { title: "Apply", robots: { index: false } };

// The applicant portal's home: sign in with a one-time code, then the person's applications and the forms open now.
export default async function Apply({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  const sent = (await searchParams).sent;
  const { data: pub } = await portalRpc<PortalPublic>("portal_public", { p_code: code });
  if (!pub) notFound();
  const token = await portalToken();
  const me = token ? (await portalRpc<PortalMe>("portal_me", { p_code: code, p_token: token })).data : null;
  if (!me) return <SignedOut code={code} pub={pub} />;
  // Upcoming events the applicant can register for (1055)
  const { data } = await portalRpc<UpcomingEvent[]>("events_upcoming", { p_code: code });
  const View = (await onPhone()) ? PhoneApplyHome : Home;
  return <View code={code} pub={pub} me={me} sent={sent} events={(data ?? []).slice(0, 6)} />;
}
