import { notFound } from "next/navigation";
import { CODE_RE, portalRpc, type PortalPublic } from "@/lib/portal";
import { partnerToken } from "@/lib/partner";
import { Section } from "@/components/ui";
import { PortalFrame } from "@/app/apply/[code]/portal-frame";
import { PartnerSignIn } from "./forms";
import { PartnerHome, type Me } from "./view";
import { onPhone } from "@/phone/on-phone";
import { PhonePartner } from "@/phone/public/partner";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partner portal", robots: { index: false } };

// The partner portal (1058): agents and consultants add students and see only their own students' progress and commission.
export default async function PartnerPortal({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  const { data: pub } = await portalRpc<PortalPublic>("portal_public", { p_code: code });
  if (!pub) notFound();
  const token = await partnerToken();
  const me = token ? (await portalRpc<Me>("partner_me", { p_code: code, p_token: token })).data : null;
  const Home = (await onPhone()) ? PhonePartner : PartnerHome;
  if (me) return <Home code={code} name={pub.name} me={me} />;
  return (
    <PortalFrame name={pub.name} title="Partner sign in">
      <Section><PartnerSignIn code={code} /></Section>
    </PortalFrame>
  );
}
