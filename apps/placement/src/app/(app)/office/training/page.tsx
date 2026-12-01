import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { TRAINING_KIND, TRAINING_STATUS } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, Table, td, linkCls } from "@/components/ui";
import { TrainingForm } from "./form";

export const metadata = { title: "Training" };
export const dynamic = "force-dynamic";

type Report = {
  trained_vs_untrained: { batch_year: number | null; trained: boolean; students: number; placed: number; rate: number | null }[];
  trainings: { id: number; name: string; kind: string; status: string; enrolled: number; completed: number; certificates: number }[];
  score_trend: { month: string; attempts: number; avg_pct: number | null }[];
};

export default async function OfficeTraining() {
  const c = await requireOffice();
  const L = loose(c.db);
  const [rep, cos] = await Promise.all([L.rpc("training_report", { p_org: c.org.id, p_batch: null }), c.isStaff ? L.from("company").select("id, name").eq("org_id", c.org.id).order("name").limit(500) : Promise.resolve({ data: [] })]);
  const r = (rep.data ?? { trained_vs_untrained: [], trainings: [], score_trend: [] }) as Report;
  const batches = [...new Set(r.trained_vs_untrained.map((x) => x.batch_year))];
  return (
    <div className="space-y-4">
      <PageHeader title="Training" sub="Aptitude, soft skills, coding and interview preparation: enrolment, attendance by check-in code or by hand, and certificates." />
      <Section title="Programmes" flush>
        {r.trainings.length ? (
          <Table head={[{ label: "Training" }, { label: "Kind" }, { label: "Enrolled", right: true }, { label: "Completed", right: true }, { label: "Certificates", right: true }, { label: "Status" }]}>
            {r.trainings.map((t) => (
              <tr key={t.id}><td className={td}><Link href={`/office/training/${t.id}`} className={linkCls}>{t.name}</Link></td><td className={td}>{TRAINING_KIND[t.kind] ?? t.kind}</td>
                <td className={td + " text-right"}>{t.enrolled}</td><td className={td + " text-right"}>{t.completed}</td><td className={td + " text-right"}>{t.certificates}</td>
                <td className={td}><Status tone={t.status === "completed" ? "off" : t.status === "cancelled" ? "bad" : "ok"}>{TRAINING_STATUS[t.status] ?? t.status}</Status></td></tr>
            ))}
          </Table>
        ) : <Empty>No training yet.</Empty>}
      </Section>
      <Section title="Placed: trained and untrained students" desc="Descriptive only: students who completed any training against those who did not, by batch. Groups under 5 show no rate. This does not show that training caused placement." flush>
        {batches.length ? (
          <Table head={[{ label: "Batch" }, { label: "Trained" }, { label: "Students", right: true }, { label: "Placed", right: true }, { label: "Rate", right: true }]}>
            {r.trained_vs_untrained.map((x) => (
              <tr key={`${x.batch_year}-${x.trained}`}><td className={td}>{x.batch_year ?? "Not given"}</td><td className={td}>{x.trained ? "Yes" : "No"}</td><td className={td + " text-right"}>{x.students}</td>
                <td className={td + " text-right"}>{x.placed}</td><td className={td + " text-right"}>{x.rate != null ? `${x.rate}%` : ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No students yet.</Empty>}
      </Section>
      {r.score_trend.length > 0 && (
        <Section title="Mock test scores by month" flush>
          <Table head={[{ label: "Month" }, { label: "Attempts", right: true }, { label: "Average", right: true }]}>
            {r.score_trend.map((m) => <tr key={m.month}><td className={td}>{fmtDate(`${m.month}-01`).replace(/^1 /, "")}</td><td className={td + " text-right"}>{m.attempts}</td><td className={td + " text-right"}>{m.avg_pct != null ? `${m.avg_pct}%` : ""}</td></tr>)}
          </Table>
        </Section>
      )}
      {c.isStaff && <Section title="Add training"><TrainingForm companies={(cos.data ?? []) as { id: number; name: string }[]} /></Section>}
    </div>
  );
}
