import { headers } from "next/headers";
import { getBrand, getUniversityLanding, slugFromHost } from "@/lib/brand-server";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { Suspended } from "@/components/suspended";
import { LoginView } from "./login-view";
import { signInOptions } from "@/app/auth/complete-sign-in";

// Public sign-in, branded from the subdomain. The console host gets a plain
// sign-in.
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ admin?: string }> }) {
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
  if (!owner && brand.schoolId) {
    const { data: inst } = await createAdminClient().from("school").select("institution_type, university_id").eq("id", brand.schoolId).maybeSingle();
    const i = inst as { institution_type?: string | null; university_id?: number | null } | null;
    if (i && !i.university_id && (i.institution_type ?? "school") === "school") office = "school office";
  }
  // which buttons this institution shows (Google, Microsoft); the console and the apex show both
  const methods = owner || !brand.schoolId ? ["google", "microsoft"] : ((await signInOptions(host))?.methods ?? ["google", "microsoft"]);
  // links a payment gateway checks for on the institution's site
  return (<>
    <LoginView brand={brand} owner={owner} methods={methods} office={office} />
    {!owner && brand.schoolId && (
      <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-4 py-3 text-[12px] text-ink-500">
        {[["about", "About us"], ["contact", "Contact us"], ["privacy", "Privacy policy"], ["terms", "Terms and conditions"], ["refund", "Refund and cancellation"], ["delivery", "Service delivery"]].map(([k, l]) => (
          <a key={k} href={`/policies/${k}`} className="hover:underline">{l}</a>))}
      </footer>
    )}
  </>);
}
