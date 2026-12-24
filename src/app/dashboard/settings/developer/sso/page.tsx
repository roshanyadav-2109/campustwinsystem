import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { CopyLine, FormGroup, SettingsHead, Whole } from "@/components/settings/kit";

// SAML single sign-on for universities: a placeholder only, hidden unless CT_SAML_SSO=1. Supabase offers SAML 2.0 on its paid
// (Pro and above) plans; CampusTwin's database is on the free plan, so nothing here is switched on or sent anywhere. When the
// owner moves to a paid plan: switch SAML on for the project, register each university's identity provider (metadata URL and
// email domains) with the Supabase CLI, and wire "Sign in with your university" to signInWithSSO({ domain }).
export default async function SsoPage() {
  if (process.env.CT_SAML_SSO !== "1") notFound();
  const s = await getSession();
  if (!s || !s.school.higherEd || !(s.isHead || s.erpCoordinator)) notFound();
  const project = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  return (
    <div>
      <SettingsHead title="Single sign-on" back={{ href: "/dashboard/settings/developer", label: "API and webhooks" }} />
      <FormGroup title="Now"><Whole><p>Off. With it, people sign in with their university login: Microsoft Entra, Okta, Google Workspace or Shibboleth. Ask CampusTwin to turn it on for your university.</p></Whole></FormGroup>
      <FormGroup title="What we will ask you for"><Whole><p>The metadata link of your identity provider, and the email endings that belong to it, such as example.edu.</p></Whole></FormGroup>
      <FormGroup title="What your provider needs">
        <Whole><p className="kc-label mb-1.5 font-semibold">Entity ID and metadata</p><CopyLine label="Entity ID and metadata" value={`${project}/auth/v1/sso/saml/metadata`} /></Whole>
        <Whole><p className="kc-label mb-1.5 font-semibold">Reply (ACS) URL</p><CopyLine label="Reply URL" value={`${project}/auth/v1/sso/saml/acs`} /></Whole>
      </FormGroup>
    </div>
  );
}
