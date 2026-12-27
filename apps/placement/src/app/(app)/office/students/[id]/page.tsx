import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { DOC_KIND_LABEL, DOC_STATUS_TONE, FIELD_LABEL, STATUS_LABEL, STATUS_TONE, VERIFIED_LABEL, show, type StudentRow } from "@/lib/student";
import { APPROVAL_LABEL, APPROVAL_TONE } from "@/lib/resume";
import { ActionForm, Submit } from "@/components/action-form";
import { PageHeader, Section, Status, Empty, Table, td, btnDanger, btnGhost, btnPrimary, btnQuiet, inputBase, inputCls, labelCls, linkCls } from "@/components/ui";
import { StudentForm } from "@/components/student-form";
import { StudentUpload } from "@/components/student-upload";
import { StudentCodes } from "@/components/student-codes";
import { DetailsForm } from "@/components/import/details-form";
import { decideChange, deleteDocumentOffice, deleteStudent, issueCodes, revealContact, reviewDocument, reviewResume, saveDocumentOffice, saveStudent, saveTerms, setStatus, unlinkStudent } from "../actions";

export const metadata = { title: "Student" };

type Term = { term: number; label: string | null; sgpa: number | null; credits: number | null; backlogs: number };
type Doc = { id: number; kind: string; title: string; issuer: string | null; status: string; reason: string | null; by_office: boolean; created_at: string };
type Req = { id: number; field: string; old_value: string | null; new_value: string; reason: string; credential_id: number | null; status: string; decision_note: string | null; created_at: string };

export default async function StudentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const sid = Number(id);
  if (!Number.isInteger(sid) || sid <= 0) notFound();
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const db = loose(ctx.db);
  const [{ data: s }, { data: terms }, { data: docs }, { data: reqs }, { data: log }, { data: built }, { data: files }, { data: prof }] = await Promise.all([
    // email, phone, date of birth and gender are not readable from the table (review M4): the edit form reads them through
    // plc.student_private (logged), the record view through "Show email and phone (logged)"
    db.from("student").select("id, roll_number, full_name, campus, department, programme, branch, batch_year, tenth_pct, twelfth_pct, diploma_pct, ug_pct, cgpa, active_backlogs, history_backlogs, gap_months, status, status_reason, verified_via, verified_at, user_id, linked_at, created_at").eq("org_id", ctx.org.id).eq("id", sid).maybeSingle(),
    db.from("academic_term").select("term, label, sgpa, credits, backlogs").eq("student_id", sid).order("term"),
    db.from("credential").select("id, kind, title, issuer, status, reason, by_office, created_at").eq("student_id", sid).order("created_at", { ascending: false }),
    db.from("change_request").select("id, field, old_value, new_value, reason, credential_id, status, decision_note, created_at").eq("student_id", sid).order("created_at", { ascending: false }).limit(30),
    db.from("student_status_log").select("from_status, to_status, reason, at").eq("student_id", sid).order("at", { ascending: false }).limit(20),
    db.from("resume").select("id, title, template_key, approval, is_default, updated_at").eq("student_id", sid).order("updated_at", { ascending: false }),
    db.from("resume_file").select("id, title, approval, is_default, bytes, created_at").eq("student_id", sid).order("created_at", { ascending: false }),
    db.from("student_profile").select("headline, skills, linkedin, github, portfolio").eq("student_id", sid).maybeSingle(),
  ]);
  if (!s) notFound();
  const { data: kept } = await db.from("student_detail").select("id, heading, value").eq("org_id", ctx.org.id).eq("student_id", sid).order("id");
  const editing = ctx.isStaff && !ctx.readOnly && sp.edit === "1";
  const priv = editing ? ((await db.rpc("student_private", { p_org: ctx.org.id, p_student: sid })).data as Partial<StudentRow> | null) : null;
  const st = { email: null, phone: null, dob: null, gender: null, ...(s as object), ...(priv ?? {}) } as StudentRow;
  await db.rpc("log_access_app", { p_org: ctx.org.id, p_kind: "view", p_ref: `student:${sid}`, p_label: st.full_name });
  const staff = ctx.isStaff && !ctx.readOnly;
  const can = !ctx.readOnly;   // faculty and office in scope may check documents and requests (the database checks scope)
  const tmap = new Map(((terms ?? []) as Term[]).map((t) => [t.term, t]));
  const maxTerm = Math.max(8, ...((terms ?? []) as Term[]).map((t) => t.term));
  const pending = ((reqs ?? []) as Req[]).filter((r) => r.status === "pending");

  return (
    <div>
      <PageHeader title={st.full_name} sub={<>{st.roll_number} · {show(st.programme)}{st.branch ? `, ${st.branch}` : ""} · batch {show(st.batch_year)} · <Status tone={STATUS_TONE[st.status] ?? "off"}>{STATUS_LABEL[st.status] ?? st.status}</Status></>}>
        {staff && !editing && <Link href={`/office/students/${sid}?edit=1`} className={linkCls}>Edit record</Link>}
        <Link href="/office/students" className={linkCls}>Students</Link>
      </PageHeader>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          {editing ? (
            <Section title="Edit record"><StudentForm s={st} campuses={ctx.campuses} departments={ctx.departments} action={saveStudent} /></Section>
          ) : (
            <Section title="Verified record" desc={st.verified_via ? `Verified by ${VERIFIED_LABEL[st.verified_via] ?? st.verified_via}${st.verified_at ? `, ${fmtWhen(st.verified_at)}` : ""}` : "Not verified yet"}>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13.5px] sm:grid-cols-3">
                {(["campus", "department", "programme", "branch", "batch_year", "tenth_pct", "twelfth_pct", "diploma_pct", "ug_pct", "cgpa", "active_backlogs", "history_backlogs", "gap_months"] as const).map((k) => (
                  <div key={k}><dt className="text-[12px] text-cx-muted">{FIELD_LABEL[k]}</dt><dd className="text-cx-text">{show(st[k])}</dd></div>
                ))}
              </dl>
              <ActionForm action={revealContact} className="mt-3"><input type="hidden" name="id" value={sid} /><button className={btnQuiet}>Show email, phone and date of birth (logged)</button></ActionForm>
            </Section>
          )}

          <Section title="Terms" desc="SGPA, credits and backlogs per term.">
            <ActionForm action={saveTerms}>
              <input type="hidden" name="id" value={sid} />
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead><tr className="text-left text-[12px] text-cx-muted"><th className="py-1 pr-2">Term</th><th className="pr-2">Label</th><th className="pr-2">SGPA</th><th className="pr-2">Credits</th><th>Backlogs</th></tr></thead>
                  <tbody>
                    {Array.from({ length: Math.min(14, maxTerm) }, (_, i) => i + 1).map((n) => {
                      const t = tmap.get(n);
                      return (
                        <tr key={n}>
                          <td className="py-1 pr-2 text-cx-muted">{n}</td>
                          <td className="pr-2"><input name={`term.${n}.label`} defaultValue={t?.label ?? ""} disabled={!staff} maxLength={40} aria-label={`Term ${n} label`} className={`${inputBase} w-28`} /></td>
                          <td className="pr-2"><input name={`term.${n}.sgpa`} defaultValue={t?.sgpa ?? ""} disabled={!staff} type="number" step="0.01" min="0" max="10" aria-label={`Term ${n} SGPA`} className={`${inputBase} w-20`} /></td>
                          <td className="pr-2"><input name={`term.${n}.credits`} defaultValue={t?.credits ?? ""} disabled={!staff} type="number" step="0.1" aria-label={`Term ${n} credits`} className={`${inputBase} w-20`} /></td>
                          <td><input name={`term.${n}.backlogs`} defaultValue={t?.backlogs ?? ""} disabled={!staff} type="number" min="0" aria-label={`Term ${n} backlogs`} className={`${inputBase} w-16`} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {staff && <div className="mt-3"><Submit className={btnGhost}>Save terms</Submit></div>}
            </ActionForm>
          </Section>

          <Section title="Correction requests" desc="Approving writes the value to the record, marks it verified, and keeps it from being overwritten by a later import.">
            {((reqs ?? []) as Req[]).length === 0 ? <Empty>No requests.</Empty> : (
              <Table head={[{ label: "Field" }, { label: "From → to" }, { label: "Reason" }, { label: "Status" }]}>
                {((reqs ?? []) as Req[]).map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{FIELD_LABEL[r.field] ?? r.field}<div className="text-[12px] text-cx-muted">{fmtWhen(r.created_at)}</div></td>
                    <td className={td}>{show(r.old_value)} → <b className="font-medium text-cx-text">{r.new_value}</b>{r.credential_id && <div><a href={fileUrl("credential", r.credential_id)} target="_blank" rel="noopener" className={linkCls}>Proof</a></div>}</td>
                    <td className={td}>{r.reason}</td>
                    <td className={td}>
                      {r.status === "pending" && can ? (
                        <ActionForm action={decideChange} className="flex flex-wrap gap-2">
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="student" value={sid} />
                          <input name="note" placeholder="Note (needed to decline)" maxLength={300} aria-label="Note" className={`${inputBase} w-44`} />
                          <button name="decision" value="approve" className={btnPrimary}>Approve</button>
                          <button name="decision" value="decline" className={btnGhost}>Decline</button>
                        </ActionForm>
                      ) : <><Status tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : r.status === "pending" ? "warn" : "off"}>{r.status}</Status>{r.decision_note && <div className="text-[12px] text-cx-muted">{r.decision_note}</div>}</>}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
            {pending.length > 0 && <p className="mt-2 text-[12px] text-cx-muted">{pending.length} waiting.</p>}
          </Section>

          <Section title="Documents">
            {can && (
              <div className="mb-4 grid gap-3 sm:grid-cols-[180px_1fr_auto]">
                <input type="hidden" id={`od-student`} value={sid} />
                <div><label htmlFor="od-kind" className={labelCls}>Type</label><select id="od-kind" className={inputCls}>{Object.entries(DOC_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label htmlFor="od-title" className={labelCls}>Title</label><input id="od-title" maxLength={120} className={inputCls} /></div>
                <div className="flex items-end"><StudentUpload id="od" kind="cred" student={sid} fields={["kind", "title", "student"]} save={saveDocumentOffice} label="Add a document" accept="application/pdf,image/jpeg,image/png" /></div>
              </div>
            )}
            {((docs ?? []) as Doc[]).length === 0 ? <Empty>No documents.</Empty> : (
              <Table head={[{ label: "Document" }, { label: "Status" }, { label: "" }]}>
                {((docs ?? []) as Doc[]).map((d) => (
                  <tr key={d.id}>
                    <td className={td}><a href={fileUrl("credential", d.id)} target="_blank" rel="noopener" className={linkCls}>{d.title}</a><div className="text-[12px] text-cx-muted">{DOC_KIND_LABEL[d.kind] ?? d.kind}{d.issuer ? ` · ${d.issuer}` : ""} · {fmtWhen(d.created_at)}</div></td>
                    <td className={td}><Status tone={DOC_STATUS_TONE[d.status] ?? "off"}>{d.status}</Status>{d.reason && <div className="text-[12px] text-cx-muted">{d.reason}</div>}</td>
                    <td className={td}>
                      {can && d.status === "pending" && (
                        <ActionForm action={reviewDocument} className="flex flex-wrap gap-2">
                          <input type="hidden" name="id" value={d.id} /><input type="hidden" name="student" value={sid} />
                          <input name="reason" placeholder="Reason (to decline)" maxLength={300} aria-label="Reason" className={`${inputBase} w-40`} />
                          <button name="decision" value="verified" className={btnPrimary}>Verify</button>
                          <button name="decision" value="rejected" className={btnGhost}>Decline</button>
                        </ActionForm>
                      )}
                      {staff && <ActionForm action={deleteDocumentOffice}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="student" value={sid} /><button className={btnQuiet}>Remove</button></ActionForm>}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Resumes">
            {((built ?? []) as { id: number }[]).length + ((files ?? []) as { id: number }[]).length === 0 ? <Empty>No resumes yet.</Empty> : (
              <ul className="space-y-2.5 text-[13.5px]">
                {((built ?? []) as { id: number; title: string; approval: string; is_default: boolean }[]).map((r) => (
                  <li key={`b${r.id}`} className="flex items-center justify-between gap-2">
                    <span><Link href={`/office/students/${sid}/resume/${r.id}`} className={linkCls}>{r.title}</Link>{r.is_default ? <span className="text-cx-muted"> · default</span> : null}</span>
                    <Status tone={APPROVAL_TONE[r.approval] ?? "off"}>{APPROVAL_LABEL[r.approval] ?? r.approval}</Status>
                  </li>
                ))}
                {((files ?? []) as { id: number; title: string; approval: string; is_default: boolean }[]).map((r) => (
                  <li key={`f${r.id}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span><a href={fileUrl("resume_file", r.id)} target="_blank" rel="noopener" className={linkCls}>{r.title}</a> <span className="text-cx-muted">PDF{r.is_default ? " · default" : ""}</span></span>
                      <Status tone={APPROVAL_TONE[r.approval] ?? "off"}>{APPROVAL_LABEL[r.approval] ?? r.approval}</Status>
                    </div>
                    {can && r.approval === "submitted" && (
                      <ActionForm action={reviewResume} className="mt-1 flex flex-wrap gap-2">
                        <input type="hidden" name="kind" value="file" /><input type="hidden" name="id" value={r.id} /><input type="hidden" name="student" value={sid} />
                        <input name="note" placeholder="What to change" maxLength={500} aria-label="Note" className={`${inputBase} w-40`} />
                        <button name="decision" value="approve" className={btnGhost}>Approve</button>
                        <button name="decision" value="changes" className={btnQuiet}>Ask changes</button>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {prof && (prof as { headline?: string }).headline && <p className="mt-3 text-[12.5px] text-cx-muted">{(prof as { headline: string }).headline}</p>}
          </Section>

          <Section title="Login" desc={st.user_id ? `Linked${st.linked_at ? ` ${fmtWhen(st.linked_at)}` : ""}.` : "Not linked yet. The student signs in with the email on this record and types the code at /claim."}>
            {staff && !st.user_id && <StudentCodes action={issueCodes} single={sid} />}
            {staff && st.user_id && (
              <ActionForm action={unlinkStudent} className="flex gap-2">
                <input type="hidden" name="id" value={sid} />
                <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required minLength={3} maxLength={280} placeholder="Reason" aria-label="Reason" className={`${inputBase} flex-1`} /></label>
                <Submit className={btnGhost}>Unlink</Submit>
              </ActionForm>
            )}
          </Section>

          {staff && (
            <Section title="Placement status" desc="Each change is logged with its reason. Only the placement head can debar.">
              <ActionForm action={setStatus} className="space-y-2">
                <input type="hidden" name="id" value={sid} />
                <select name="status" defaultValue={st.status} aria-label="Status" className={inputCls}>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <input name="reason" maxLength={300} placeholder="Reason" aria-label="Reason" className={inputCls} />
                <Submit className={btnGhost}>Change status</Submit>
              </ActionForm>
              {((log ?? []) as { from_status: string | null; to_status: string; reason: string | null; at: string }[]).length > 0 && (
                <ul className="mt-3 space-y-1 text-[12.5px] text-cx-text-2">
                  {((log ?? []) as { from_status: string | null; to_status: string; reason: string | null; at: string }[]).map((l, i) => (
                    <li key={i}>{fmtWhen(l.at)}: {STATUS_LABEL[l.from_status ?? ""] ?? l.from_status ?? "—"} → {STATUS_LABEL[l.to_status] ?? l.to_status}{l.reason ? ` (${l.reason})` : ""}</li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          {ctx.isHead && !ctx.readOnly && (
            <Section title="Remove record">
              <ActionForm action={deleteStudent} className="flex gap-2">
                <input type="hidden" name="id" value={sid} />
                <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-cx-muted">Type remove to confirm <input name="confirm" required placeholder="Type remove" aria-label="Type remove to confirm" className={`${inputBase} flex-1`} /></label>
                <Submit className={btnDanger} pending="Removing">Remove</Submit>
              </ActionForm>
              <p className="mt-2 text-[12px] text-cx-muted">Students with applications or offers cannot be removed; mark them graduated or opted out instead.</p>
            </Section>
          )}
        </div>
      </div>
      {!!kept?.length && <DetailsForm record={sid} rows={kept} canEdit={staff} />}
    </div>
  );
}
