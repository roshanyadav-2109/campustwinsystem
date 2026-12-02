import { higherWords } from "@/i18n/translate";
import { getSession } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { EmptyState } from "@/components/ui/empty";
import { numParam, strParam } from "@/lib/utils";
import {
  filterEnquiries, followUpsDue, getAdmissionYear, getAdmissionStaff, getClassList, getEnquiries, getFollowups, sourceReport, statusCounts,
} from "@/lib/data/admissions";
import { isSource, isStatus } from "@/components/admissions/shared";
import { AdmissionsBoard } from "@/components/admissions/admissions-board";

type SP = Promise<Record<string, string | string[] | undefined>>;

// Admissions and enquiries (office and principal). The office enters and
// updates enquiries; the principal reads. Filters live in the address bar.
export default async function AdmissionsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/admissions");
  if (denied) return denied;
  const session = (await getSession())!;
  // The menu decides who sees the tab; the data is for principal and office only.
  if (!session.seesAll) {
    return <EmptyState art="no-access" title="You don't have access to this page" hint={higherWords("Admissions are handled by the school office.", session.school.edition)} />;
  }

  const sp = await searchParams;
  const year = await getAdmissionYear();
  if (!year) {
    return <EmptyState art="nothing-yet" title="No academic year is set up yet" hint="The office creates each new year and starts it on the Promotion page; a brand-new institution's first year is opened by CampusTwin support. Then enquiries can be recorded here." />;
  }

  const [classes, staff] = await Promise.all([getClassList(), getAdmissionStaff()]);
  const loaded = await getEnquiries(year.id, classes, staff);
  if (loaded.missing) {
    return <EmptyState art="coming-soon" title="Admissions are not set up yet" hint="This page will work once the admissions tables have been added to the database." />;
  }
  const all = loaded.rows;

  const statusParam = strParam(sp.status);
  const sourceParam = strParam(sp.source);
  const classParam = numParam(sp.class);
  const filter = {
    status: isStatus(statusParam) ? statusParam : null,
    source: isSource(sourceParam) ? sourceParam : null,
    classId: classParam && classes.some((c) => c.id === classParam) ? classParam : null,
    q: (strParam(sp.q) ?? "").slice(0, 80),
  };
  const rows = filterEnquiries(all, filter);

  const openId = numParam(sp.id);
  const openEnquiry = openId ? all.find((r) => r.id === openId) ?? null : null;
  const followups = openEnquiry ? await getFollowups(openEnquiry.id) : [];

  return (
    <AdmissionsBoard
      rows={rows}
      total={all.length}
      counts={statusCounts(all)}
      due={followUpsDue(all)}
      report={sourceReport(all)}
      classes={classes}
      staff={staff}
      yearName={year.name}
      canEdit={session.staffRole === "office"}
      detail={openEnquiry ? { enquiry: openEnquiry, followups } : null}
    />
  );
}
