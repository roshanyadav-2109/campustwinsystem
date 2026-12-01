import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { fileUrl } from "@/lib/files";
import { DOC_KIND_LABEL, FIELD_LABEL, show } from "@/lib/student";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Section, Empty, Table, td, btnGhost, btnPrimary, btnQuiet, inputBase, linkCls } from "@/components/ui";
import { decideChange, reviewDocument, reviewResume } from "../actions";

export const metadata = { title: "Checks and requests" };

type Q = { kind: "change" | "document"; id: number; student_id: number; student_name: string; roll_number: string; programme: string | null; field: string;
  old_value: string | null; new_value: string | null; reason: string | null; credential_id: number | null; title: string | null; created_at: string };
type R = { kind: "built" | "file"; id: number; student_id: number; student_name: string; roll_number: string; programme: string | null; title: string; at: string };

// Everything waiting for the signed-in office or faculty person, within their scope.
export default async function Review() {
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const [{ data: q }, { data: rq }] = await Promise.all([
    loose(ctx.db).rpc("student_review_queue", { p_org: ctx.org.id, p_limit: 200 }),
    loose(ctx.db).rpc("resume_review_queue", { p_org: ctx.org.id, p_limit: 200 }),
  ]);
  const items = (q ?? []) as Q[];
  const changes = items.filter((i) => i.kind === "change");
  const docs = items.filter((i) => i.kind === "document");
  const resumes = (rq ?? []) as R[];
  const ro = ctx.readOnly;
  const who = (i: { student_id: number; student_name: string; roll_number: string; programme: string | null }) => (
    <><Link href={`/office/students/${i.student_id}`} className={linkCls}>{i.student_name}</Link><div className="text-[12px] text-cx-muted">{i.roll_number} · {show(i.programme)}</div></>
  );
  return (
    <div>
      <PageHeader title="Checks and requests" sub={`${changes.length} corrections, ${docs.length} documents, ${resumes.length} resumes waiting`}><Link href="/office/students" className={linkCls}>Students</Link></PageHeader>
      <div className="space-y-4">
        <Section title="Corrections asked by students" flush>
          {changes.length === 0 ? <div className="p-5"><Empty>Nothing waiting.</Empty></div> : (
            <Table head={[{ label: "Student" }, { label: "Field" }, { label: "From → to" }, { label: "Reason" }, { label: "" }]}>
              {changes.map((c) => (
                <tr key={c.id}>
                  <td className={td}>{who(c)}</td>
                  <td className={td}>{FIELD_LABEL[c.field] ?? c.field}<div className="text-[12px] text-cx-muted">{fmtWhen(c.created_at)}</div></td>
                  <td className={td}>{show(c.old_value)} → <b className="font-medium text-cx-text">{c.new_value}</b>{c.credential_id && <div><a href={fileUrl("credential", c.credential_id)} target="_blank" rel="noopener" className={linkCls}>{c.title ?? "Proof"}</a></div>}</td>
                  <td className={td}>{c.reason}</td>
                  <td className={td}>{!ro && (
                    <ActionForm action={decideChange} className="flex flex-wrap gap-2">
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="student" value={c.student_id} />
                      <input name="note" placeholder="Note (needed to decline)" maxLength={300} aria-label="Note" className={`${inputBase} w-44`} />
                      <button name="decision" value="approve" className={btnPrimary}>Approve</button>
                      <button name="decision" value="decline" className={btnGhost}>Decline</button>
                    </ActionForm>
                  )}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        <Section title="Documents to check" flush>
          {docs.length === 0 ? <div className="p-5"><Empty>Nothing waiting.</Empty></div> : (
            <Table head={[{ label: "Student" }, { label: "Document" }, { label: "" }]}>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td className={td}>{who(d)}</td>
                  <td className={td}><a href={fileUrl("credential", d.id)} target="_blank" rel="noopener" className={linkCls}>{d.title}</a><div className="text-[12px] text-cx-muted">{DOC_KIND_LABEL[d.field] ?? d.field} · {fmtWhen(d.created_at)}</div></td>
                  <td className={td}>{!ro && (
                    <ActionForm action={reviewDocument} className="flex flex-wrap gap-2">
                      <input type="hidden" name="id" value={d.id} /><input type="hidden" name="student" value={d.student_id} />
                      <input name="reason" placeholder="Reason (to decline)" maxLength={300} aria-label="Reason" className={`${inputBase} w-44`} />
                      <button name="decision" value="verified" className={btnPrimary}>Verify</button>
                      <button name="decision" value="rejected" className={btnGhost}>Decline</button>
                    </ActionForm>
                  )}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        <Section title="Resumes sent for approval" flush>
          {resumes.length === 0 ? <div className="p-5"><Empty>Nothing waiting.</Empty></div> : (
            <Table head={[{ label: "Student" }, { label: "Resume" }, { label: "" }]}>
              {resumes.map((r) => (
                <tr key={`${r.kind}${r.id}`}>
                  <td className={td}>{who(r)}</td>
                  <td className={td}>
                    {r.kind === "built" ? <Link href={`/office/students/${r.student_id}/resume/${r.id}`} className={linkCls}>{r.title}</Link>
                      : <a href={fileUrl("resume_file", r.id)} target="_blank" rel="noopener" className={linkCls}>{r.title} (PDF)</a>}
                    <div className="text-[12px] text-cx-muted">{fmtWhen(r.at)}</div>
                  </td>
                  <td className={td}>{!ro && (
                    <ActionForm action={reviewResume} className="flex flex-wrap gap-2">
                      <input type="hidden" name="kind" value={r.kind} /><input type="hidden" name="id" value={r.id} /><input type="hidden" name="student" value={r.student_id} />
                      <input name="note" placeholder="What to change" maxLength={500} aria-label="Note" className={`${inputBase} w-44`} />
                      <button name="decision" value="approve" className={btnPrimary}>Approve</button>
                      <button name="decision" value="changes" className={btnQuiet}>Ask changes</button>
                    </ActionForm>
                  )}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      </div>
    </div>
  );
}
