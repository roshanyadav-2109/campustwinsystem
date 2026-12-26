import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { pickYear, yearLabel, yearRange, meetingState, type MeetingRow } from "@/lib/meetings";
import { esc, printPage, type Letterhead } from "@/lib/meeting-print";

export const dynamic = "force-dynamic";

// The year's meetings on the letterhead, for accreditation files. Only meetings the person may see are in it; confidential
// committees are left out unless ?committee= asks for that one.
export async function GET(req: Request) {
  const { db, org } = await getCtx();
  const sp = new URL(req.url).searchParams;
  const year = pickYear(sp.get("year") ?? undefined);
  const committee = /^\d+$/.test(sp.get("committee") ?? "") ? Number(sp.get("committee")) : null;
  const { from, to } = yearRange(year);
  const l = loose(db);
  const [{ data }, { data: o }] = await Promise.all([
    l.rpc("meeting_list", { p_org: org.id, p_from: from, p_to: to, p_committee: committee }),
    l.rpc("meeting_letterhead", { p_org: org.id }),
  ]);
  const rows = ((data ?? []) as MeetingRow[]).filter((r) => !r.cancelled && (committee || !r.confidential)).reverse();
  const head = (o ?? {}) as Partial<Letterhead>;
  const body = `<h1>Committee meetings, ${esc(yearLabel(year))}</h1>${rows.length ? `<table><tr><th>Date</th><th>Committee</th><th>Meeting</th><th>Present</th><th>Quorum</th><th>Decisions</th><th>Actions done</th><th>Minutes</th></tr>${rows.map((r) =>
    `<tr><td>${esc(fmtDate(r.held_on))}</td><td>${esc(r.committee)}</td><td>${esc(r.title)}</td><td>${r.recorded ? `${r.present} of ${r.members}` : ""}</td><td>${r.recorded ? (r.present >= r.quorum ? "Met" : "Not met") : ""}</td><td>${r.decisions}</td><td>${r.actions ? `${r.actions_done} of ${r.actions}` : ""}</td><td>${esc(meetingState(r).label)}</td></tr>`).join("")}</table>` : "<p>No meetings in this year.</p>"}`;
  return printPage(`Committee meetings ${yearLabel(year)}`, { name: head.name ?? org.name, address: head.address ?? null, phone: head.phone ?? null, logo: head.logo ?? null }, body);
}
