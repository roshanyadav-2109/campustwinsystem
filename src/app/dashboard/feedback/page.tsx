import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getDashT } from "@/i18n/server";
import { fmtDate } from "@/i18n/format";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody } from "@/components/ui/card";
import { StatusPill, type Status } from "@/components/ui/status";
import { FeedbackForm } from "@/components/feedback/feedback-ui";
import { FeedbackList } from "@/components/feedback/feedback-staff";
import { PageHead } from "@/ui/parts";
import { getMyChildren } from "@/lib/data/analytics";
import { guardTab } from "@/lib/access";
import { untyped } from "@/lib/comms-db";

const st: Record<string, Status> = { new: "watch", read: "flat", responded: "up" };

export default async function FeedbackPage() {
  const denied = await guardTab("/dashboard/feedback");
  if (denied) return denied;
  const session = (await getSession())!;
  const supabase = await createClient();
  const { t, locale } = await getDashT();
  const isGuardian = session.role === "guardian";

  // Feedback is in the comms schema; the student's name (public.student) is read separately.
  const { data: fbData } = await untyped(supabase).schema("comms")
    .from("feedback")
    .select("id, subject, body, status, response, created_at, student_id")
    .order("created_at", { ascending: false });
  const fb = (fbData ?? []) as { id: number; subject: string; body: string; status: string; response: string | null; created_at: string; student_id: number | null }[];
  const studentIds = [...new Set(fb.map((f) => f.student_id).filter((x): x is number => x != null))];
  const { data: stData } = studentIds.length ? await supabase.from("student").select("id, full_name").in("id", studentIds) : { data: [] };
  const studentName = new Map((stData ?? []).map((s) => [s.id, s.full_name]));
  const rows = fb.map(({ student_id, ...f }) => {
    const full_name = student_id != null ? studentName.get(student_id) : undefined;
    return { ...f, student: full_name ? { full_name } : null };
  });

  if (!isGuardian) {
    return (
      <div>
        <PageHead title={t("feedback.title")} />
        <FeedbackList rows={rows.map((f) => ({ id: f.id, subject: f.subject, body: f.body, status: f.status, response: f.response, at: fmtDate(locale, f.created_at), student: f.student?.full_name ?? "" }))} />
      </div>
    );
  }
  const children = await getMyChildren();

  return (
    <div>
      <PageHeader title={t("feedback.title")} />
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          {rows && rows.length ? (
            rows.map((f) => {
              const name = (f.student as unknown as { full_name: string } | null)?.full_name ?? "—";
              return (
                <Card key={f.id}>
                  <CardBody>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-ink-900">{f.subject}</div>
                        <div className="text-[12px] text-muted">{name} {fmtDate(locale, f.created_at)}</div>
                      </div>
                      <StatusPill status={st[f.status]}>{t(`feedback.${f.status}`)}</StatusPill>
                    </div>
                    <p className="mt-2 text-[14px] text-ink-700">{f.body}</p>
                    {f.response && (
                      <div className="mt-3 rounded-sm border-l-2 border-gold-500 bg-gold-100/50 px-3 py-2 text-[13px] text-ink-700">
                        {f.response}
                      </div>
                    )}
                  </CardBody>
                </Card>
              );
            })
          ) : (
            <EmptyState title={t("common.noData")} hint={t("feedback.send")} />
          )}
        </div>
        {children.length > 0 && <FeedbackForm kids={children} />}
      </div>
    </div>
  );
}
