import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";

export const dynamic = "force-dynamic";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const when = (s: unknown) => (s ? new Date(String(s)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "");

// A printable case file (print to PDF from the browser). Built from desk.case_file, which checks that the person may see the
// case and writes the export to the case log and the access log.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("case_file", { p_ticket: Number(id) });
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  const t = data.ticket;
  const rows = (a: unknown[], f: (x: Record<string, unknown>) => string) => (a as Record<string, unknown>[]).map(f).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Case file ${esc(t.ref ?? t.number)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 16px;color:#111}h1{font-size:20px}h2{font-size:16px;margin-top:24px;border-bottom:1px solid #ccc;padding-bottom:4px}
table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #eee;padding:4px 6px;text-align:left;vertical-align:top}.m{color:#555;font-size:12px}@media print{a{display:none}}</style></head><body>
<p class="m">Confidential case file. Exported ${esc(when(new Date().toISOString()))}. This export is logged.</p>
<h1>${esc(t.subject)}</h1><p class="m">${esc(t.ref ?? "#" + t.number)} | ${esc(data.workflow ?? "")} | ${esc(data.committee ?? "")} | status ${esc(t.status)} | opened ${esc(when(t.created_at))}</p>
<p><b>${esc(t.requester_name)}</b> ${esc(t.requester_email ?? "")} ${esc(t.requester_phone ?? "")}</p><p style="white-space:pre-line">${esc(t.description)}</p>
<h2>Stages and decisions</h2><table><tr><th>Stage</th><th>Owner</th><th>Due</th><th>Decision and reasons</th></tr>${rows(data.stages, (s) => `<tr><td>${esc(s.step_name)}${s.superseded_by ? " (superseded)" : ""}</td><td>${esc(s.owner_role)}</td><td>${esc(when(s.due_at))}</td><td>${s.decision ? `<b>${esc(s.decision)}</b>. ${esc(s.reasons)}<br><span class="m">Signed ${esc(when(s.decided_at))}, ${esc(s.signature ? String(s.signature).slice(0, 16) : "")}</span>` : "Open"}</td></tr>`)}</table>
<h2>Case team</h2><table>${rows(data.members, (m) => `<tr><td>${esc(m.email)}</td><td>${esc(m.capacity)}</td><td>${esc(m.reason)}</td><td>${esc(when(m.added_at))}${m.removed_at ? ", removed " + esc(when(m.removed_at)) : ""}</td></tr>`)}</table>
<h2>Notes and notices</h2>${rows(data.messages, (m) => `<p><span class="m">${m.internal ? "Internal note" : "Message"} by ${esc(m.author)}, ${esc(when(m.at))}</span><br>${esc(m.body)}</p>`)}
<h2>Case log</h2><table>${rows(data.events, (e) => `<tr><td>${esc(when(e.created_at))}</td><td>${esc(e.kind)}${e.decision ? ": " + esc(e.decision) : ""}</td><td>${esc(e.reason)}</td></tr>`)}</table>
<h2>Files</h2><ul>${rows(data.attachments, (a) => `<li>${esc(a.name)} (${esc(a.mime)}, ${esc(a.size)} bytes, sha256 ${esc(a.sha256)})</li>`)}</ul>
<p><a href="javascript:print()">Print</a></p></body></html>`;
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
