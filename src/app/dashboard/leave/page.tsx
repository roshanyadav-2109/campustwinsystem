import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { attach } from "@/lib/acad-db";
import { getDashT } from "@/i18n/server";
import { fmtDate } from "@/i18n/format";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusPill, type Status } from "@/components/ui/status";
import { LeaveDecision, ProofLink } from "@/components/leave/leave-ui";
import { StudentLeave } from "@/components/student/leave";
import { readAttendance, todayIST } from "@/components/dashboards/student/home-data";
import { AbsenceList } from "@/components/leave/absence-ui";
import { getMyChildren } from "@/lib/data/analytics";
import { getAbsenceNotices } from "@/lib/data/absence";
import { guardTab } from "@/lib/access";
import { BulkProvider, BulkTick } from "@/components/ui/bulk";
import { approveLeaves } from "./actions";

const statusStatus: Record<string, Status> = { pending: "watch", approved: "up", rejected: "down", cancelled: "flat" };

export default async function LeavePage() {
  const denied = await guardTab("/dashboard/leave");
  if (denied) return denied;
  const session = (await getSession())!;
  const supabase = await createClient();
  const { t, locale } = await getDashT();
  const isOwner = session.role === "student" || session.role === "guardian";
  const isGuardian = session.role === "guardian";
  const higherEd = !!session.school.higherEd;
  const KIND: Record<string, string> = { medical: "Medical leave", on_duty: "Event or sports" };

  const [{ data: rowsRaw }, notices, children] = await Promise.all([
    supabase.schema("acad" as never).from("leave_application" as never)
      .select("id, from_date, to_date, reason, status, kind, file_key, student_id, decision_note")
      .order("created_at", { ascending: false }),
    getAbsenceNotices(),
    isGuardian ? getMyChildren() : Promise.resolve([]),
  ]);
  if (rowsRaw) await attach(supabase, rowsRaw, "student_id", "student", "student", "full_name");
  const rowsAll = (rowsRaw ?? null) as unknown as { id: number; from_date: string; to_date: string; reason: string; status: string; kind: string; file_key: string | null; decision_note: string | null; student: { full_name: string } | null }[] | null;
  // waiting requests first (newest first within each), so the ones to decide are at the top
  const rows = rowsAll ? [...rowsAll].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")) : null;
  const bulkIds = rows ? rows.filter((l) => l.status === "pending").map((l) => l.id) : [];

  // students and parents: their own page, the requests as one table and the form in the side panel
  if (isOwner) {
    const students = isGuardian ? children.map((c) => ({ id: c.id, full_name: c.full_name })) : higherEd && session.role === "student" && session.studentId ? [{ id: session.studentId, full_name: session.fullName || "Me" }] : [];
    // the attendance the leave touches, for each student leave can be asked for
    const attendance = Object.fromEntries(await Promise.all(students.map(async (c) => [c.id, await readAttendance(c.id, session.schoolId, higherEd).catch(() => null)] as const)));
    return (
      <StudentLeave title={t("nav.leave")} higherEd={higherEd} guardian={isGuardian} students={students} notices={notices} today={todayIST()} attendance={attendance}
        leaves={(rowsAll ?? []).map((l) => ({ id: l.id, student: l.student?.full_name ?? "", from: l.from_date, to: l.to_date, reason: l.reason, status: l.status, kind: l.kind, proof: l.file_key ? l.file_key.split(".").pop() ?? "pdf" : null, note: l.decision_note }))} />
    );
  }

  return (
    <div>
      <PageHeader title={t("leave.title")} />
      <div>
        <div className="space-y-5">
          {/* Absence notices, made when a class teacher marks a pupil absent */}
          <Card>
            <CardBody>
              <AbsenceList notices={notices} />
            </CardBody>
          </Card>

          {/* Leave applications: the class teacher decides */}
            <Card>
              <CardHeader title={t("leave.title")} />
              <CardBody className="space-y-3 pt-1">
                {rows && rows.length ? (
                  <BulkProvider ids={bulkIds} verb="Approve" action={approveLeaves}>
                  <div className="space-y-3">
                  {rows.map((l) => {
                    const name = (l.student as unknown as { full_name: string } | null)?.full_name ?? "—";
                    return (
                      <div key={l.id} className="rounded-md border border-hair bg-surface p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            {l.status === "pending" && <BulkTick id={l.id} label={name} />}
                            <div className="text-[14px] font-semibold text-ink-900">{name}</div>
                            <div className="mt-0.5 text-[13px] text-ink-500 tabular">{fmtDate(locale, l.from_date)} – {fmtDate(locale, l.to_date)}</div>
                            {KIND[(l as unknown as { kind: string }).kind] && <div className="mt-0.5 text-[12px] font-medium text-ink-700">{KIND[(l as unknown as { kind: string }).kind]}</div>}
                            <p className="mt-1 text-[14px] text-ink-700">{l.reason}</p>
                            {(l as unknown as { file_key: string | null }).file_key && <ProofLink leaveId={l.id} />}
                            {(l.status === "rejected" || l.status === "cancelled") && l.decision_note && (
                              <p className="mt-1.5 text-[13px] text-ink-700"><span className="font-medium">{l.status === "rejected" ? "Declined" : "Cancelled"}:</span> {l.decision_note}</p>
                            )}
                          </div>
                          <StatusPill status={statusStatus[l.status]}>{t(`leave.${l.status}`)}</StatusPill>
                        </div>
                        {l.status === "pending" && (
                          <div className="mt-3 border-t border-hair pt-3"><LeaveDecision id={l.id} /></div>
                        )}
                      </div>
                    );
                  })}
                  </div>
                  </BulkProvider>
                ) : (
                  <EmptyState title={t("common.noData")} />
                )}
              </CardBody>
            </Card>
        </div>
      </div>
    </div>
  );
}
