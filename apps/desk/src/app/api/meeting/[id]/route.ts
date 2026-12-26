import { NextResponse } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/statute";
import { TASK_STATUS_LABEL } from "@/lib/tasks";
import { timeText, type MeetingView } from "@/lib/meetings";
import { esc, printPage } from "@/lib/meeting-print";

export const dynamic = "force-dynamic";

// Agenda (?doc=agenda) or minutes of one meeting. desk.meeting_view refuses anyone who may not see it.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("meeting_view", { p_meeting: Number(id) });
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  const v = data as MeetingView;
  const m = v.meeting;
  const agenda = new URL(req.url).searchParams.get("doc") === "agenda";
  const present = v.people.filter((p) => p.present);
  const names = (list: MeetingView["people"]) => list.map((p) => `${esc(p.name)} (${esc(ROLE_LABEL[p.role] ?? p.role)})`).join(", ") || "None";

  const head = `${m.confidential ? '<p class="m"><b>Confidential</b></p>' : ""}
<h1>${agenda ? "Agenda" : m.approved_at ? "Minutes" : "Draft minutes, not yet approved"}: ${esc(v.committee.name)}</h1>
<p>${esc(m.title)}<br>${esc(fmtDate(m.held_on))} at ${esc(timeText(m.starts_at))}${m.place ? `, ${esc(m.place)}` : ""}${m.link ? `<br>${esc(m.link)}` : ""}</p>
${m.cancelled_at ? `<p><b>Cancelled:</b> ${esc(m.cancel_reason)}</p>` : ""}`;

  let body: string;
  if (agenda) {
    body = `${head}<ol>${v.items.map((i) => `<li>${esc(i.title)}</li>`).join("")}</ol><p><b>Members called:</b> ${names(v.people)}</p>`;
  } else {
    const attendance = m.attendance_at
      ? `<p><b>Present:</b> ${names(present)}<br><b>Absent:</b> ${names(v.people.filter((p) => !p.present))}<br>
<b>Quorum:</b> ${m.quorum} needed, ${present.length} present, ${present.length >= m.quorum ? "met" : "not met"}</p>`
      : '<p class="m">Attendance not recorded.</p>';
    body = `${head}${attendance}${v.items.map((i, n) => `<h2>${n + 1}. ${esc(i.title)}</h2>
${i.minutes ? `<p class="t">${esc(i.minutes)}</p>` : ""}${i.decision ? `<p class="t"><b>Decision:</b> ${esc(i.decision)}</p>` : ""}
${i.actions.length ? `<table><tr><th>Action</th><th>Person</th><th>Due</th><th>Status</th></tr>${i.actions.map((a) => `<tr><td>${esc(a.title)}</td><td>${esc(a.who)}</td><td>${esc(fmtDate(a.due_date))}</td><td>${esc(TASK_STATUS_LABEL[a.status] ?? a.status)}</td></tr>`).join("")}</table>` : ""}`).join("")}
${v.corrections.length ? `<h2>Corrections recorded after approval</h2>${v.corrections.map((c) => {
      const n = v.items.findIndex((i) => i.id === c.item_id);
      return `<p class="t">${n >= 0 ? `Item ${n + 1}: ` : ""}${esc(c.body)}<br><span class="m">${esc(c.by)}, ${esc(fmtWhen(c.at))}</span></p>`;
    }).join("")}` : ""}
${m.approved_at ? `<p class="sign">Approved by the chair, ${esc(m.approved_by_name)}, on ${esc(fmtWhen(m.approved_at))}</p>` : '<p class="sign">Chair</p>'}`;
  }
  return printPage(`${agenda ? "Agenda" : "Minutes"}, ${v.committee.name}, ${m.held_on}`, v.letterhead, body);
}
