import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getMyChildren } from "@/lib/data/analytics";
import { getMyStudentProfile, type MyProfile } from "@/lib/data/my-profile";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { higherWords } from "@/i18n/translate";
import { Btn, Choice, PageHead } from "@/ui/parts";
import { Icon } from "@/ui/kit";
import { FactBlocks, None, Records } from "@/components/student/record-list";
import { detailRows, type Fix } from "@/components/details/detail-rows";
import { loadMyDetails, type MyDetails } from "./actions";

const TITLE = "Personal details";

// A student's own details: their photo, phone, APAAR ID and parents' contact can be changed here; everything else the office
// holds is shown read-only (database function my_student_profile, 0993), with how much of it is filled in.
// A parent sees the same for their child, and changes nothing here.
export default async function DetailsPage({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const denied = await guardTab("/dashboard/details");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  const higherEd = !!session.school.higherEd;
  const yearWord = higherWords("School year", session.school.edition);

  if (session.role === "guardian") {
    const kids = await getMyChildren();
    const want = Number((await searchParams).child) || (await chosenChildCookie());
    const kid = kids.find((k) => k.id === want) ?? kids[0];
    if (!kid) return <div><PageHead title={TITLE} /><None>No child is linked to your account. Ask the office.</None></div>;
    const p = await getMyStudentProfile(kid.id);
    const fix: Fix = { href: "/dashboard/contacts", label: "Ask the office" };
    return (
      <div>
        <PageHead title={TITLE}><Btn kind="primary" href={fix.href}>{fix.label}</Btn></PageHead>
        {kids.length > 1 && <Choice label="Choose a child" items={kids.map((k) => ({ href: `/dashboard/details?child=${k.id}`, label: k.full_name, active: k.id === kid.id }))} />}
        {p ? <Details key={kid.id} p={p} d={null} higherEd={higherEd} fix={fix} yearWord={yearWord} /> : <None>These details are not available. Ask the office.</None>}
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
  const fix: Fix = { href: correctionHref, label: "Request a correction" };
  return (
    <div>
      <PageHead title={TITLE}>{details && <Btn kind="primary" href={fix.href}>{fix.label}</Btn>}</PageHead>
      {details ? <Details p={p} d={details} higherEd={higherEd} fix={fix} yearWord={yearWord} /> : <None>Your details are not available. Ask the office.</None>}
    </div>
  );
}

function Details(props: { p: MyProfile | null; d: MyDetails | null; higherEd: boolean; fix: Fix; yearWord: string }) {
  const { rows, sections, missing, percent } = detailRows(props);
  return (
    <>
      <FactBlocks facts={[["Admission number", props.d?.admissionNo ?? props.p?.admission_no], [props.higherEd ? "Programme and section" : "Class and section", props.p?.class ?? props.d?.classSection],
        ["Filled in", percent !== null && `${percent}%`], ["To be added", missing.length > 0 && <span key="m" className="inline-flex items-center gap-2"><span className="text-down"><Icon name="warning-circle" size={18} /></span>{missing.length} {missing.length === 1 ? "detail" : "details"}</span>]]} />
      <Records label="My details" size={200} columns={[{ label: "Section", width: "24%", wide: true }, { label: "Detail", width: "28%" }, { label: "On record" }]} rows={rows} search="Search details"
        filters={[
          { key: "section", label: "Section", options: [{ value: "", label: "All" }, ...sections.map((s) => ({ value: s, label: s }))] },
          { key: "show", label: "Show", options: [{ value: "", label: "All details" }, { value: "gap", label: "To be added" }, ...(props.d ? [{ value: "own", label: "I can change" }] : [])] },
        ]} />
    </>
  );
}
