import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { surveyFromTemplate, copySurvey } from "../../engage-actions";

export const metadata = { title: "Surveys" };

export default async function OfficeSurveys() {
  const { db, org, isOfficeAdmin } = await requireOffice();
  const { data } = await loose(db).from("survey").select("id, title, kind, status, anonymous, opens_at, closes_at, created_at").eq("org_id", org.id).order("created_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as { id: number; title: string; kind: string; status: string; anonymous: boolean; closes_at: string | null; created_at: string }[];
  return (
    <div>
      <PageHeader title="Surveys" sub="Alumni feedback, career tracer and your own forms. Results are counted in the database.">
        {isOfficeAdmin && (
          <>
            <Link href="/office/surveys/new" className={btnPrimary}>New survey</Link>
            <ActionForm action={surveyFromTemplate}><input type="hidden" name="template" value="naac_feedback" /><Submit className={btnGhost}>Add alumni feedback template</Submit></ActionForm>
            <ActionForm action={surveyFromTemplate}><input type="hidden" name="template" value="tracer" /><Submit className={btnGhost}>Add career tracer template</Submit></ActionForm>
          </>
        )}
      </PageHeader>
      <p className="mb-3 text-[12.5px] text-cx-muted">Templates are starting points: confirm the wording against the current format of your accreditation body or ranking before you rely on them.</p>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Survey" }, { label: "Kind" }, { label: "Status" }, { label: "Closes" }, { label: "" }]}>
            {rows.map((s) => (
              <tr key={s.id}>
                <td className={td}><Link href={`/office/surveys/${s.id}`} className={linkCls}>{s.title}</Link>{s.anonymous ? " (anonymous)" : ""}</td>
                <td className={td}>{s.kind}</td>
                <td className={td}><Status tone={s.status === "open" ? "ok" : s.status === "draft" ? "warn" : "off"}>{s.status}</Status></td>
                <td className={td}>{s.closes_at ? fmtWhen(s.closes_at) : ""}</td>
                <td className={`${td} text-right`}>{isOfficeAdmin && <ActionForm action={copySurvey}><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet} pending="Copying">Copy</Submit></ActionForm>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No surveys yet.</Empty>}
      </Section>
    </div>
  );
}
