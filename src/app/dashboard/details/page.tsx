import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getMyChildren } from "@/lib/data/analytics";
import { getMyStudentProfile } from "@/lib/data/my-profile";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { MyDetailsForm } from "@/components/details/my-details-form";
import { FullProfile } from "@/components/details/full-profile";
import { PhotoUpload } from "@/components/photo-upload";
import { loadMyDetails, signMyPhotoUpload, saveMyPhoto, removeMyPhoto } from "./actions";

// A student's own details: their phone, APAAR ID and parents' contact can be changed here; everything else the office
// holds is shown read-only (database function my_student_profile, 0993), with a "Profile complete" meter.
// A parent sees the same for their child (pick one with the tabs).
export default async function DetailsPage({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const denied = await guardTab("/dashboard/details");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const higherEd = !!session.school.higherEd;

  if (session.role === "guardian") {
    const kids = await getMyChildren();
    const want = Number((await searchParams).child) || (await chosenChildCookie());
    const kid = kids.find((k) => k.id === want) ?? kids[0];
    if (!kid) return <div><PageHeader title="Personal details" /><EmptyState art="nothing-yet" title="No children linked" hint="Ask the school office." /></div>;
    const p = await getMyStudentProfile(kid.id);
    return (
      <div className="space-y-5">
        <PageHeader title="Personal details" />
        {kids.length > 1 && (
          <nav className="flex flex-wrap gap-1.5" aria-label="Choose a child">
            {kids.map((k) => (
              <Link key={k.id} href={`/dashboard/details?child=${k.id}`} aria-current={k.id === kid.id ? "true" : undefined}
                className={`rounded-md border px-2.5 py-1 text-[13px] ${k.id === kid.id ? "border-ink-900 bg-panel font-medium" : "border-hair text-ink-700 hover:border-ink-500"}`}>{k.full_name}</Link>
            ))}
          </nav>
        )}
        {p ? <FullProfile p={p} higherEd={higherEd} who="parent" correctionHref="/dashboard/contacts" />
          : <EmptyState art="nothing-yet" title="These details aren't available" hint="Ask the office." />}
      </div>
    );
  }

  const [details, p] = await Promise.all([loadMyDetails(), session.studentId ? getMyStudentProfile(session.studentId) : Promise.resolve(null)]);
  // "Request a correction": the office's general or correction request type if the institution has one, else the requests page
  let correctionHref = "/dashboard/my-requests";
  const { data } = await (await createClient()).rpc("desk_my_requests" as never, { p_product: "campustwin", p_org: null } as never);
  const types = ((data as { types?: { id: number; name: string }[] } | null)?.types ?? []);
  const t = types.find((x) => /correct|change|update|detail|record/i.test(x.name)) ?? types.find((x) => /general|other|office|help/i.test(x.name));
  if (t) correctionHref = `/dashboard/my-requests?type=${t.id}`;
  return (
    <div>
      <PageHeader title="Personal details" />
      {details
        ? (
          <div className="space-y-6">
            {p && <FullProfile p={p} higherEd={higherEd} who="student" correctionHref={correctionHref} />}
            <PhotoUpload url={details.photoUrl} name={details.name} sign={signMyPhotoUpload} save={saveMyPhoto} remove={removeMyPhoto} />
            <MyDetailsForm details={details} />
          </div>
        )
        : <EmptyState art="nothing-yet" title="Your details aren't available" hint="Ask the office." />}
    </div>
  );
}
