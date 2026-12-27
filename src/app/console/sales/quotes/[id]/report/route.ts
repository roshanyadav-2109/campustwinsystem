import { NextResponse, type NextRequest } from "next/server";
import { getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";

// The price report: one plain page that prints or saves as PDF from the browser. It never shows the internal margin or cost.
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getConsoleUser();
  if (!u) return new NextResponse("Not allowed.", { status: 403 });
  const g = await S.quoteGet(u.email, Number((await params).id));
  if (!g.quote || !g.lead) return new NextResponse("Not found.", { status: 404 });
  const q = g.quote, r = q.result, l = g.lead;
  const download = req.nextUrl.searchParams.get("download") === "1";
  const users = r.unit === "user";
  const rows = r.yearly.map((y) => `<tr><td>Year ${y.year}</td><td class="n">${y.students.toLocaleString("en-IN")}${users ? `<br><span class="muted">${(y.student_users ?? 0).toLocaleString("en-IN")} students, ${(y.staff_users ?? 0).toLocaleString("en-IN")} staff</span>` : ""}</td><td class="n">${esc(S.inr(y.price_per_student))}</td><td class="n">${esc(S.inr(y.amount))}</td></tr>` +
    (y.lines.length > 1 ? y.lines.map((c) => `<tr class="sub"><td>${esc(c.campus)}</td><td class="n">${c.students.toLocaleString("en-IN")}</td><td></td><td class="n">${esc(S.inr(c.amount))}</td></tr>`).join("") : "")).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(q.number)} v${q.revision} price report</title>
<style>body{font:14px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#111;max-width:760px;margin:24px auto;padding:0 16px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:22px 0 6px}
table{width:100%;border-collapse:collapse}th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left}th{font-weight:600}.n{text-align:right;font-variant-numeric:tabular-nums}.sub td{color:#555;font-size:13px}
.tot td{font-weight:600}.muted{color:#555}button{margin:0 0 16px;padding:6px 12px}@media print{button{display:none}body{margin:0}}</style></head><body>
<button onclick="window.print()">Print or save as PDF</button>
<h1>Price report ${esc(q.number)} v${q.revision}</h1>
<p class="muted">For ${esc(l.institution)}${l.city ? ", " + esc(l.city) : ""}. Prepared ${esc(S.dmy(q.created_at))}. Valid until ${esc(S.dmy(q.valid_until))}.</p>
<h2>CampusTwin subscription</h2>
<table><thead><tr><th>Year</th><th class="n">${users ? "Users" : "Students"}</th><th class="n">Price per ${users ? "user" : "student"}</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<p class="muted">${esc(r.years)} year(s), ${esc(S.PLAN_NAME[r.payment_plan])}.${q.discount_pct > 0 ? ` Includes a discount of ${esc(q.discount_pct)}%.` : ""}${r.per_student_whole_course != null ? ` Per student for the whole ${r.course_years}-year course, paid upfront per batch: ${esc(S.inr(r.per_student_whole_course))}.` : ""}</p>
${users ? `<p class="muted">A student with their parents is one user. Each teacher or staff member with a sign-in is one user.</p>` : ""}
<h2>Totals</h2>
<table><tbody><tr><td>Subscription</td><td class="n">${esc(S.inr(r.subtotal))}</td></tr>${r.setup_fee > 0 ? `<tr><td>One-time set-up and data migration</td><td class="n">${esc(S.inr(r.setup_fee))}</td></tr>` : ""}
<tr><td>GST ${esc(r.gst_pct)}%</td><td class="n">${esc(S.inr(r.gst))}</td></tr><tr class="tot"><td>Total</td><td class="n">${esc(S.inr(r.total))}</td></tr></tbody></table>
${r.erp && r.erp.saving > 0 ? `<h2>Compared with your current system</h2><p>Your current ERP over ${r.years} year(s): ${esc(S.inr(r.erp.contract_total))}. Saving with CampusTwin: <strong>${esc(S.inr(r.erp.saving))}</strong>.</p>` : ""}
<p class="muted">SMS and WhatsApp credits are not included in the plan price. Prices are in Indian rupees.</p>
</body></html>`;
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    ...(download ? { "content-disposition": `attachment; filename="${q.number}-v${q.revision}.html"` } : {}) } });
}
