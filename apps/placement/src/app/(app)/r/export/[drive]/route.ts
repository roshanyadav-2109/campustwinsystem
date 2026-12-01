import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csv } from "@/lib/report-export";
import { FIELD_LABEL, fieldText, type Applicant } from "@/lib/recruiter";
import { APP_STATUS } from "@/lib/drive";

// Applicants of one drive as CSV for the recruiter: the same rows and fields as the screen (consenting students, fields the
// institution allows, contact only when allowed). plc.r_applicants logs the view; the export itself is logged too.
export async function GET(_req: Request, ctx: { params: Promise<{ drive: string }> }) {
  const { drive } = await ctx.params;
  const id = Number(drive);
  const c = await getCtx();
  if (!c.isRecruiter || !Number.isInteger(id) || id <= 0) return new NextResponse("Not found", { status: 404 });
  const L = loose(c.db);
  const { data, error } = await L.rpc("r_applicants", { p_org: c.org.id, p_drive: id, p_status: null, p_limit: 1000, p_offset: 0 });
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  const fields = ((data.fields ?? []) as string[]).filter((f) => f !== "resume");
  const rows = (data.rows ?? []) as Applicant[];
  const withContact = rows.some((r) => r.email || r.phone);
  await L.rpc("log_access", { p_org: c.org.id, p_kind: "export", p_ref: `drive_applicants:${id}`, p_label: `Recruiter exported ${rows.length} applicants`, p_reason: null, p_detail: null });
  const head = [...fields.map((f) => FIELD_LABEL[f] ?? f), "Job", "Stage", ...(withContact ? ["Email", "Phone"] : [])];
  const body = rows.map((a) => [...fields.map((f) => fieldText(a, f)), a.job, APP_STATUS[a.status] ?? a.status, ...(withContact ? [a.email ?? "", a.phone ?? ""] : [])]);
  return new NextResponse(csv([head, ...body]), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="applicants-drive-${id}.csv"`, "Cache-Control": "private, no-store" },
  });
}
