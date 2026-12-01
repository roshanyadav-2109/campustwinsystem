import Link from "next/link";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { DOC_KIND_LABEL, DOC_STATUS_TONE, FIELD_LABEL, NEEDS_PROOF, REQUESTABLE, STATUS_LABEL, VERIFIED_LABEL, show } from "@/lib/student";
import { ActionForm, Submit } from "@/components/action-form";
import { PageHeader, Section, Status, Empty, Table, td, btnGhost, btnPrimary, btnQuiet, inputCls, labelCls, linkCls } from "@/components/ui";
import { StudentUpload } from "@/components/student-upload";
import { StudentChecklist } from "@/components/student-dashboard";
import { deleteDocument, removePhoto, requestChange, saveDocument, savePhoto, saveProfile, updatePhone, withdrawChange } from "./actions";

export const metadata = { title: "My profile" };

type Doc = { id: number; kind: string; title: string; issuer: string | null; status: string; reason: string | null; by_office: boolean; created_at: string };
type Req = { id: number; field: string; old_value: string | null; new_value: string; reason: string; status: string; note: string | null; created_at: string };

const VERIFIED_FIELDS = ["roll_number", "full_name", "email", "dob", "gender", "campus", "department", "programme", "branch", "batch_year",
  "tenth_pct", "twelfth_pct", "diploma_pct", "ug_pct", "cgpa", "active_backlogs", "history_backlogs", "gap_months"];

export default async function MyProfile() {
  const ctx = await requireStudent();
  const [{ data }, { data: mine }] = await Promise.all([
    loose(ctx.db).rpc("my_student_profile", { p_org: ctx.org.id }),
    loose(ctx.db).rpc("my_resumes", { p_org: ctx.org.id }),
  ]);
  const resumes = ((mine ?? []) as unknown[]).length;
  if (!data) return <Empty>Your student record could not be read.</Empty>;
  const s = data.student as Record<string, unknown>;
  const p = (data.profile ?? {}) as Record<string, unknown>;
  const docs = (data.documents ?? []) as Doc[];
  const reqs = (data.requests ?? []) as Req[];
  const settings = data.settings as { allow_photo: boolean; students_upload_documents: boolean };
  const ro = ctx.readOnly;
  const arr = (v: unknown) => ((v as string[] | undefined) ?? []).join(", ");

  return (
    <div>
      <PageHeader title="My profile" sub={`${show(s.full_name)} · ${show(s.roll_number)} · ${STATUS_LABEL[String(s.status)] ?? s.status}`}>
        <Link href="/s/resume" className={linkCls}>My resumes</Link>
      </PageHeader>
      <StudentChecklist profile={p} student={s} documents={docs} resumes={resumes} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Section title="Academic record" desc={`Kept by the placement office${s.verified_via ? ` · verified by ${VERIFIED_LABEL[String(s.verified_via)] ?? s.verified_via}` : ""}. To correct a value, send a request below.`}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-3">
              {VERIFIED_FIELDS.map((k) => (
                <div key={k}><dt className="text-[12px] text-cx-muted">{FIELD_LABEL[k]}</dt><dd className="text-cx-text">{k === "dob" ? fmtDate(s[k] as string | null) : show(s[k])}</dd></div>
              ))}
            </dl>
            {(data.terms as { term: number; label: string | null; sgpa: number | null; credits: number | null; backlogs: number }[]).length > 0 && (
              <p className="mt-3 text-[13px] text-cx-text-2">SGPA: {(data.terms as { term: number; label: string | null; sgpa: number | null }[]).map((t) => `${t.label || `Term ${t.term}`} ${t.sgpa ?? "–"}`).join(" · ")}</p>
            )}
            {s.status_reason ? <p className="mt-2 text-[13px] text-cx-text-2">Status note: {String(s.status_reason)}</p> : null}
          </Section>

          <Section title="Ask to correct a value" desc="Marks, backlogs and date of birth need a document that shows the correct value (upload it under Documents first).">
            {ro ? <Empty>The plan has ended; requests cannot be sent.</Empty> : (
              <ActionForm action={requestChange} reset className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="rq-field" className={labelCls}>Field</label>
                  <select id="rq-field" name="field" required className={inputCls}>
                    {REQUESTABLE.map((k) => <option key={k} value={k}>{FIELD_LABEL[k]}{NEEDS_PROOF.has(k) ? " (needs a document)" : ""}</option>)}
                  </select>
                </div>
                <div><label htmlFor="rq-value" className={labelCls}>Correct value</label><input id="rq-value" name="value" required maxLength={150} className={inputCls} placeholder="8.62, 2003-07-31, female" /></div>
                <div className="sm:col-span-2"><label htmlFor="rq-reason" className={labelCls}>Why is the current value wrong?</label><input id="rq-reason" name="reason" required minLength={3} maxLength={500} className={inputCls} /></div>
                <div>
                  <label htmlFor="rq-cred" className={labelCls}>Proof document</label>
                  <select id="rq-cred" name="credential" className={inputCls}>
                    <option value="">None</option>
                    {docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </div>
                <div className="flex items-end"><Submit className={btnPrimary} pending="Sending">Send request</Submit></div>
              </ActionForm>
            )}
            {reqs.length > 0 && (
              <div className="mt-4">
                <Table head={[{ label: "Field" }, { label: "From → to" }, { label: "Status" }, { label: "" }]}>
                  {reqs.map((r) => (
                    <tr key={r.id}>
                      <td className={td}>{FIELD_LABEL[r.field] ?? r.field}<div className="text-[12px] text-cx-muted">{fmtWhen(r.created_at)}</div></td>
                      <td className={td}>{show(r.old_value)} → {r.new_value}</td>
                      <td className={td}><Status tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : r.status === "pending" ? "warn" : "off"}>{r.status}</Status>{r.note && <div className="text-[12px] text-cx-muted">{r.note}</div>}</td>
                      <td className={td}>{r.status === "pending" && !ro && <ActionForm action={withdrawChange}><input type="hidden" name="id" value={r.id} /><button className={btnQuiet}>Withdraw</button></ActionForm>}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </Section>

          <Section title="Documents" desc="Marksheets and certificates (PDF, JPEG or PNG, up to 5 MB). Private: only you and the placement office can open them.">
            {!ro && settings.students_upload_documents && (
              <div className="mb-4 grid gap-3 sm:grid-cols-[180px_1fr_1fr_auto]">
                <div>
                  <label htmlFor="doc-kind" className={labelCls}>Type</label>
                  <select id="doc-kind" className={inputCls}>{Object.entries(DOC_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                </div>
                <div><label htmlFor="doc-title" className={labelCls}>Title</label><input id="doc-title" maxLength={120} className={inputCls} placeholder="Semester 5 marksheet" /></div>
                <div><label htmlFor="doc-issuer" className={labelCls}>Issued by</label><input id="doc-issuer" maxLength={120} className={inputCls} /></div>
                <div className="flex items-end"><StudentUpload id="doc" kind="cred" fields={["kind", "title", "issuer"]} save={saveDocument} label="Choose file" accept="application/pdf,image/jpeg,image/png" /></div>
              </div>
            )}
            {docs.length === 0 ? <Empty>No documents yet.</Empty> : (
              <Table head={[{ label: "Document" }, { label: "Status" }, { label: "" }]}>
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td className={td}><a href={fileUrl("credential", d.id)} className={linkCls} target="_blank" rel="noopener">{d.title}</a>
                      <div className="text-[12px] text-cx-muted">{DOC_KIND_LABEL[d.kind] ?? d.kind}{d.issuer ? ` · ${d.issuer}` : ""}{d.by_office ? " · added by the office" : ""}</div></td>
                    <td className={td}><Status tone={DOC_STATUS_TONE[d.status] ?? "off"}>{d.status}</Status>{d.reason && <div className="text-[12px] text-cx-muted">{d.reason}</div>}</td>
                    <td className={td}>{d.status !== "verified" && !ro && <ActionForm action={deleteDocument}><input type="hidden" name="id" value={d.id} /><button className={btnQuiet}>Remove</button></ActionForm>}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="About me" desc="Yours to edit. Shown on your resumes.">
            <ActionForm action={saveProfile} className="space-y-3">
              <div><label htmlFor="headline" className={labelCls}>Headline</label><input id="headline" name="headline" maxLength={160} defaultValue={String(p.headline ?? "")} className={inputCls} placeholder="Final-year B.Tech, backend and data" /></div>
              <div><label htmlFor="about" className={labelCls}>About</label><textarea id="about" name="about" rows={4} maxLength={2000} defaultValue={String(p.about ?? "")} className={inputCls} /></div>
              <div><label htmlFor="skills" className={labelCls}>Skills (comma separated)</label><input id="skills" name="skills" defaultValue={arr(p.skills)} className={inputCls} /></div>
              <div><label htmlFor="languages" className={labelCls}>Languages</label><input id="languages" name="languages" defaultValue={arr(p.languages)} className={inputCls} /></div>
              <div><label htmlFor="preferred_locations" className={labelCls}>Preferred locations</label><input id="preferred_locations" name="preferred_locations" defaultValue={arr(p.preferred_locations)} className={inputCls} /></div>
              <div><label htmlFor="linkedin" className={labelCls}>LinkedIn</label><input id="linkedin" name="linkedin" defaultValue={String(p.linkedin ?? "")} className={inputCls} placeholder="https://linkedin.com/in/..." /></div>
              <div><label htmlFor="github" className={labelCls}>GitHub</label><input id="github" name="github" defaultValue={String(p.github ?? "")} className={inputCls} /></div>
              <div><label htmlFor="portfolio" className={labelCls}>Portfolio</label><input id="portfolio" name="portfolio" defaultValue={String(p.portfolio ?? "")} className={inputCls} /></div>
              {!ro && <Submit className={btnPrimary}>Save</Submit>}
            </ActionForm>
          </Section>

          <Section title="Phone">
            <ActionForm action={updatePhone} className="flex items-end gap-2">
              <div className="flex-1"><label htmlFor="phone" className={labelCls}>Mobile number</label><input id="phone" name="phone" required maxLength={20} defaultValue={String(s.phone ?? "")} className={inputCls} /></div>
              {!ro && <Submit className={btnGhost}>Save</Submit>}
            </ActionForm>
            <p className="mt-2 text-[12px] text-cx-muted">Your email ({show(s.email)}) is the one on your institution record; ask the placement office to change it.</p>
          </Section>

          {settings.allow_photo && (
            <Section title="Photo" desc="Optional. Shown only on resumes where you turn it on. JPEG, PNG or WebP up to 1 MB.">
              {Boolean(p.has_photo) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={fileUrl("photo", Number(s.id))} alt="Your photo" className="mb-3 h-28 w-24 rounded object-cover" />
              )}
              {!ro && <div className="flex gap-2">
                <StudentUpload id="photo" kind="photo" save={savePhoto} label={p.has_photo ? "Replace photo" : "Add photo"} accept="image/jpeg,image/png,image/webp" />
                {Boolean(p.has_photo) && <ActionForm action={removePhoto}><button className={btnQuiet}>Remove</button></ActionForm>}
              </div>}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
