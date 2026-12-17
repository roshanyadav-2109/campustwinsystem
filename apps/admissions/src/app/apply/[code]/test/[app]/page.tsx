import { notFound, redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken, type PortalPublic } from "@/lib/portal";
import { PortalFrame } from "../../portal-frame";
import { TestRoom, type Paper } from "./room";

export const dynamic = "force-dynamic";
export const metadata = { title: "Online test", robots: { index: false } };

export default async function TestPage({ params }: { params: Promise<{ code: string; app: string }> }) {
  const { code, app } = await params;
  if (!CODE_RE.test(code) || !/^\d{1,18}$/.test(app)) notFound();
  const token = await portalToken();
  if (!token) redirect(`/apply/${code}`);
  const [{ data: pub }, { data: paper }] = await Promise.all([
    portalRpc<PortalPublic>("portal_public", { p_code: code }),
    portalRpc<Paper>("portal_test_paper", { p_code: code, p_token: token, p_app: Number(app) }),
  ]);
  if (!pub || !paper) notFound();
  return (
    <PortalFrame name={pub.name}>
      <TestRoom code={code} app={Number(app)} paper={paper} />
    </PortalFrame>
  );
}
