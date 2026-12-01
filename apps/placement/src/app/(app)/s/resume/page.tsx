import Link from "next/link";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { APPROVAL_LABEL, APPROVAL_TONE, TEMPLATES } from "@/lib/resume";
import { ActionForm, Submit } from "@/components/action-form";
import { PageHeader, Section, Status, Empty, Table, td, btnPrimary, btnQuiet, inputCls, labelCls, linkCls } from "@/components/ui";
import { StudentUpload } from "@/components/student-upload";
import { deleteResume, makeDefault, newResume, saveResumeFile, submitResume } from "./actions";

export const metadata = { title: "My resumes" };

type Row = { kind: "built" | "file"; id: number; title: string; template_key: string | null; is_default: boolean; approval: string; review_note: string | null; bytes: number | null; at: string };

export default async function MyResumes() {
  const ctx = await requireStudent();
  const [{ data }, { data: st }] = await Promise.all([
    loose(ctx.db).rpc("my_resumes", { p_org: ctx.org.id }),
    loose(ctx.db).from("student_settings").select("require_resume_approval").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const rows = (data ?? []) as Row[];
  const approval = !!st?.require_resume_approval;
  const built = rows.filter((r) => r.kind === "built").length;
  const files = rows.filter((r) => r.kind === "file").length;
  const ro = ctx.readOnly;

  return (
    <div>
      <PageHeader title="My resumes" sub={approval ? "Your placement office approves resumes before you can use them for a drive." : "Build a resume here, or upload your own PDF."}>
        <Link href="/s/profile" className={linkCls}>My profile</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="Resumes" desc="The default resume is the one offered first when you apply." flush>
          {rows.length === 0 ? <div className="p-5"><Empty>No resumes yet.</Empty></div> : (
            <Table head={[{ label: "Resume" }, { label: "Status" }, { label: "" }]}>
              {rows.map((r) => (
                <tr key={`${r.kind}-${r.id}`}>
                  <td className={td}>
                    {r.kind === "built"
                      ? <Link href={`/s/resume/${r.id}`} className={linkCls}>{r.title}</Link>
                      : <a href={fileUrl("resume_file", r.id)} target="_blank" rel="noopener" className={linkCls}>{r.title}</a>}
                    <div className="text-[12px] text-cx-muted">
                      {r.kind === "built" ? `Built · ${TEMPLATES.find((t) => t.key === r.template_key)?.label ?? r.template_key}` : `Uploaded PDF · ${Math.ceil((r.bytes ?? 0) / 1024)} KB`} · {fmtWhen(r.at)}{r.is_default ? " · default" : ""}
                    </div>
                  </td>
                  <td className={td}>
                    {approval || r.approval !== "draft" ? <Status tone={APPROVAL_TONE[r.approval] ?? "off"}>{APPROVAL_LABEL[r.approval] ?? r.approval}</Status> : <span className="text-cx-muted">—</span>}
                    {r.review_note && <div className="text-[12px] text-cx-muted">{r.review_note}</div>}
                  </td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    {!ro && (
                      <div className="flex justify-end gap-3">
                        {r.kind === "built" && approval && (r.approval === "draft" || r.approval === "changes_requested") && (
                          <ActionForm action={submitResume}><input type="hidden" name="id" value={r.id} /><button className={btnQuiet}>Send for approval</button></ActionForm>
                        )}
                        {!r.is_default && <ActionForm action={makeDefault}><input type="hidden" name="kind" value={r.kind} /><input type="hidden" name="id" value={r.id} /><button className={btnQuiet}>Make default</button></ActionForm>}
                        {r.kind === "built" && <Link href={`/s/resume/${r.id}/print`} className={btnQuiet}>Print</Link>}
                        <ActionForm action={deleteResume}><input type="hidden" name="kind" value={r.kind} /><input type="hidden" name="id" value={r.id} /><button className={btnQuiet}>Remove</button></ActionForm>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        {!ro && (
          <div className="space-y-4">
            <Section title="Build a resume" desc="Education and marks are filled in from your institution record.">
              {built >= 5 ? <Empty>You have 5 built resumes; remove one to add another.</Empty> : (
                <ActionForm action={newResume} className="space-y-3">
                  <div><label htmlFor="title" className={labelCls}>Name it</label><input id="title" name="title" maxLength={80} defaultValue="My resume" className={inputCls} /></div>
                  <div>
                    <span className={labelCls}>Template</span>
                    {TEMPLATES.map((t, i) => (
                      <label key={t.key} className="flex items-start gap-2 py-1 text-[13.5px]">
                        <input type="radio" name="template" value={t.key} defaultChecked={i === 0} className="mt-1" />
                        <span><b className="font-medium text-cx-text">{t.label}</b> <span className="text-cx-text-2">{t.note}</span></span>
                      </label>
                    ))}
                  </div>
                  <Submit className={btnPrimary} pending="Creating">Create</Submit>
                </ActionForm>
              )}
            </Section>
            <Section title="Upload a PDF" desc="PDF only, up to 2 MB, at most 3 uploaded resumes.">
              {files >= 3 ? <Empty>You have 3 uploaded resumes; remove one to add another.</Empty> : (
                <div className="space-y-3">
                  <div><label htmlFor="up-title" className={labelCls}>Name it</label><input id="up-title" maxLength={80} defaultValue="Resume" className={inputCls} /></div>
                  <StudentUpload id="up" kind="resume" fields={["title"]} save={saveResumeFile} label="Choose PDF" accept="application/pdf" />
                </div>
              )}
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}
