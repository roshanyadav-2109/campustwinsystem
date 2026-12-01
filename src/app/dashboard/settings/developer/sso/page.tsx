import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";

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
    <div className="space-y-5">
      <PageHeader title="Single sign-on (SAML)" description="Let staff and students sign in with the university's own login (Microsoft Entra, Okta, Google Workspace or Shibboleth). Not available yet." />
      <Card>
        <CardHeader title="Your university's identity provider" />
        <CardBody>
          <p className="text-[13px] text-down">Not switched on. SAML needs a paid database plan; ask CampusTwin to enable it for your university.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Identity provider metadata URL" htmlFor="sso-meta"><Input id="sso-meta" disabled placeholder="https://login.example.edu/saml/metadata" /></Field>
            <Field label="Email domains" htmlFor="sso-dom" hint="Who is sent to your login page, like example.edu"><Input id="sso-dom" disabled placeholder="example.edu" /></Field>
          </div>
          <p className="mt-4 text-[13px] text-ink-700">Give your identity provider these values when it is switched on:</p>
          <ul className="mt-1 space-y-0.5 text-[13px] text-ink-900">
            <li>Entity ID and metadata: <code className="font-mono">{project}/auth/v1/sso/saml/metadata</code></li>
            <li>Reply (ACS) URL: <code className="font-mono">{project}/auth/v1/sso/saml/acs</code></li>
          </ul>
          <div className="mt-4"><Button disabled>Save</Button></div>
        </CardBody>
      </Card>
    </div>
  );
}
