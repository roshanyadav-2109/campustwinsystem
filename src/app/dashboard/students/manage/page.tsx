import { createClient } from "@/lib/supabase/server";
import { IdCardsForSection } from "@/components/students/id-cards";
import { BulkUpload } from "@/components/manage/students/bulk-upload";
import { DetailsUpload } from "@/components/manage/students/details-upload";
import { UdiseExport } from "@/components/manage/students/udise-export";
import { PhotoBulkUpload } from "@/components/students/student-photo";
import { LeavingReports, type AbsenteeRow, type LeaverRow, type ProvisionalRow } from "@/components/lead/leaving-reports";
import { CampusTransfers } from "@/components/lead/campus-transfers";
import { AddStudent, StudentRecords } from "@/components/lead/student-records";
import { Records, type RecordRow } from "@/components/student/record-list";
import { guardTab } from "@/lib/access";
import { getCurrentYear, getSession } from "@/lib/session";
import { getStaffScope } from "@/lib/data/scope";
import { getReference } from "@/lib/data/reference";
import { numParam, strParam } from "@/lib/utils";
import { incomingTransfers } from "@/app/dashboard/students/[id]/photo-actions";
import { listStudents } from "./data";
import type { SectionRef } from "./rules";
import { istToday } from "@/lib/clock";
import { Btn, Empty, PageHead, Tabs } from "@/ui/parts";

type SP = Promise<Record<string, string | string[] | undefined>>;
const BASE = "/dashboard/students/manage";

// Student records (the office and the head; the IT coordinator adds and corrects students): this year's students with search,
// class and page in the address, the files made from them, who left or stays away, and moves between campuses.
export default async function ManageStudentsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const sp = await searchParams;
  const [year, scope, session] = await Promise.all([getCurrentYear(), getStaffScope(), getSession()]);
  if (!year) return <div><PageHead title="Student records" /><Empty art="no-school-year" icon="calendar" title="No academic year is set up yet" line="The office starts each new year on the Promotion page. CampusTwin support opens a new institution's first year." /></div>;

  // the IT coordinator (and CampusTwin Support working as one, 0273) adds students to any section
  const secList = !scope.isAdmin && session?.erpCoordinator
    ? (await getReference()).sections.map((s) => ({ id: s.id, name: s.name, class_name: s.class?.name ?? "", class_level: s.class?.level ?? 0 }))
    : scope.sections;
  const sections: SectionRef[] = secList.map((s) => ({
    id: s.id, label: `${s.class_name}-${s.name}`, className: s.class_name, sectionName: s.name, classLevel: s.class_level,
  }));
  const ids = sections.map((x) => ({ id: x.id, label: x.label }));
  // identity numbers, ID cards and UDISE stay with the office; certificates are kept in Eternity Desk (0946)
  const office = !!session?.isAdminScope, moves = office && !!session?.school.higherEd;
  const asked = strParam(sp.view), view = asked === "upload" ? "upload" : office && (asked === "files" || asked === "left") ? asked : moves && asked === "moves" ? "moves" : "list";

  if (view === "upload") return (
    <div><PageHead title="Upload a list of students" back={{ href: BASE, label: "Student records" }} /><BulkUpload sections={sections} /></div>
  );

  const wanted = numParam(sp.section), sectionId = wanted && sections.some((s) => s.id === wanted) ? wanted : null;
  return (
    <div>
      <PageHead title="Student records"><Btn icon="upload-simple" href={`${BASE}?view=upload`}>Upload a list</Btn><AddStudent sections={sections} sectionId={sectionId} startOpen={strParam(sp.add) === "1"} /></PageHead>
      {office && <Tabs label="Student records" items={[
        { href: BASE, label: "Students", active: view === "list" }, { href: `${BASE}?view=files`, label: "Files and ID cards", active: view === "files" },
        { href: `${BASE}?view=left`, label: "Leaving and absence", active: view === "left" }, ...(moves ? [{ href: `${BASE}?view=moves`, label: "Campus transfers", active: view === "moves" }] : []),
      ]} />}
      {view === "list" ? <List sections={sections} sectionId={sectionId} yearId={year.id} q={(strParam(sp.q) ?? "").trim()} left={strParam(sp.show) === "left"} page={Math.max(0, Math.floor(numParam(sp.page) ?? 0))} edition={session?.school.edition} />
        : view === "files" ? <Files sections={ids} />
        : view === "left" ? <Leaving yearId={year.id} edition={session?.school.edition} />
        : <Moves schoolId={session!.schoolId} />}
    </div>
  );
}

async function List({ sections, edition, ...ask }: { sections: SectionRef[]; edition?: "school" | "college" | "university"; yearId: number; sectionId: number | null; q: string; left: boolean; page: number }) {
  const list = await listStudents(ask);
  return <StudentRecords rows={list.rows} total={list.total} page={list.page} pageSize={list.pageSize} sections={sections} edition={edition} />;
}

function Files({ sections }: { sections: { id: number; label: string }[] }) {
  const rows: RecordRow[] = [
    { id: "cards", name: "ID cards", cells: ["ID cards", "Print the cards of a section"], body: <IdCardsForSection sections={sections} /> },
    { id: "photos", name: "Student photos", cells: ["Student photos", "Upload many at once"], body: <PhotoBulkUpload /> },
    { id: "details", name: "More details", cells: ["More details", "Upload address, blood group, APAAR ID and others from Excel"], body: <DetailsUpload /> },
    { id: "udise", name: "UDISE+ student data", cells: ["UDISE+ student data", "Download it, or see what is missing"], body: <UdiseExport sections={sections} /> },
  ];
  return <Records label="Files and ID cards" columns={[{ label: "File", width: "34%" }, { label: "What you can do" }]} rows={rows} />;
}

// who left and why this year, and long absences (0622)
async function Leaving({ yearId, edition }: { yearId: number; edition?: "school" | "college" | "university" }) {
  const supabase = await createClient();
  const { data: yr } = await supabase.from("academic_year").select("start_date, end_date").eq("id", yearId).maybeSingle();
  const [lv, ab, pv] = await Promise.all([
    yr ? supabase.rpc("leavers_report" as never, { p_from: yr.start_date, p_to: [yr.end_date, istToday()].sort()[1] } as never) : Promise.resolve({ data: [] }),
    supabase.rpc("long_absentees" as never, { p_days: 30 } as never),
    supabase.rpc("provisional_students" as never),
  ]);
  return <LeavingReports leavers={(lv.data ?? []) as unknown as LeaverRow[]} absentees={(ab.data ?? []) as unknown as AbsenteeRow[]} provisional={(pv.data ?? []) as unknown as ProvisionalRow[]} days={30} edition={edition} />;
}

async function Moves({ schoolId }: { schoolId: number }) {
  const supabase = await createClient();
  const [rows, { data }] = await Promise.all([incomingTransfers(), supabase.from("school").select("transfer_fee" as "id").eq("id", schoolId).maybeSingle()]);
  return <CampusTransfers rows={rows} fee={(data as unknown as { transfer_fee: number | null } | null)?.transfer_fee ?? null} />;
}
