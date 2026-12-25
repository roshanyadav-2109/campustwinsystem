import { headers } from "next/headers";
import { getBrand, getUniversityLanding, slugFromHost } from "@/lib/brand-server";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { Suspended } from "@/components/suspended";
import { LoginView, type Campus } from "./login-view";
import { signInOptions } from "@/app/auth/complete-sign-in";

// Public sign-in, branded from the subdomain. The console host gets a plain
// sign-in.
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ admin?: string; look?: string }> }) {
  const host = (await headers()).get("host");
  const owner = slugFromHost(host) === "console";
  const brand = await getBrand();
  if (brand.slug && brand.status === "suspended") return <Suspended name={brand.name} />;
  // a closed institution (0930): the notice; its account's main admin may still sign in to restore it or download its records
  if (brand.slug && (brand.status === "archived" || (brand.status === "closed" && (await searchParams).admin !== "1"))) {
    const { Closed } = await import("@/components/closed");
    return <Closed name={brand.name} archived={brand.status === "archived"} adminSignIn={brand.status === "closed"} />;
  }
  // a university's own address has no sign-in of its own: people sign in on their campus (the landing page lists them)
  if (!owner && !brand.schoolId && (await getUniversityLanding())) redirect("/");
  // who adds people: a school's office, or (college, university, the apex) the institution's office
  let office = "institution's office";
  let campuses: Campus[] = [];
  if (!owner && brand.schoolId) {
    const { data: inst } = await createAdminClient().from("school").select("institution_type, university_id").eq("id", brand.schoolId).maybeSingle();
    const i = inst as { institution_type?: string | null; university_id?: number | null } | null;
    if (i && !i.university_id && (i.institution_type ?? "school") === "school") office = "school office";
    // a campus of a university with several campuses: a dropdown to pick the campus (owner, 25 Dec 2026)
    if (i?.university_id) {
      const { data: sibs } = await createAdminClient().from("school").select("id, slug, name, status").eq("university_id", i.university_id).order("name");
      const live = ((sibs ?? []) as { id: number; slug: string; name: string; status: string | null }[]).filter((c) => !["deleted", "archived", "closed", "suspended"].includes(c.status ?? ""));
      const suffix = process.env.NEXT_PUBLIC_HOST_SUFFIX || "", base = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
      if (live.length > 1) campuses = live.map((c) => ({ name: c.name, href: c.id === brand.schoolId ? "/login" : `https://${c.slug}${suffix}.${base}/login`, current: c.id === brand.schoolId }));
    }
  }
  // which buttons this institution shows (Google, Microsoft); the console and the apex show both
  // (the demo environment has no Google / Microsoft sign-in: its one-click demo sign-in is at /sandbox)
  const sandbox = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1";
  // the demo shows the buttons for review (they cannot finish there: a demo has no Google / Microsoft sign-in)
  const methods = sandbox ? ["google", "microsoft"] : owner || !brand.schoolId ? ["google", "microsoft"] : ((await signInOptions(host))?.methods ?? ["google", "microsoft"]);
  // which of the three pages (owner, 25 Dec 2026): our console, the institution on campustwin.org, or its own domain.
  // The demo build may preview the own-domain page with ?look=own, since a demo has no domain of its own.
  const bare = (host ?? "").split(":")[0].toLowerCase();
  const ownDomain = !!brand.schoolId && !!bare && !/(^|\.)campustwin\.org$/.test(bare) && !/(^|\.)localhost$|^127\.0\.0\.1$/.test(bare);
  const kind = owner ? "company" : ownDomain || (sandbox && (await searchParams).look === "own") ? "own" : "campus";
  // links a payment gateway checks for on the institution's site
  return (<>
    {sandbox && <p className="px-4 pt-4 text-center text-[13px]"><a href="/sandbox" className="font-medium text-[#2a5ee0] hover:underline">Demo environment: one-click sign-in for every role</a></p>}
    <LoginView brand={brand} kind={kind} methods={methods} office={office} campuses={campuses} />
    {!owner && brand.schoolId && (
      <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-4 py-3 text-[12px] text-ink-500">
        {[["about", "About us"], ["contact", "Contact us"], ["privacy", "Privacy policy"], ["terms", "Terms and conditions"], ["refund", "Refund and cancellation"], ["delivery", "Service delivery"]].map(([k, l]) => (
          <a key={k} href={`/policies/${k}`} className="hover:underline">{l}</a>))}
      </footer>
    )}
  </>);
}
