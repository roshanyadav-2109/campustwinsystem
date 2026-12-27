import type { PdfDoc } from "@/lib/pdf";
import type { Report } from "./types";

/** The year's report of one club, for the file. */
export function clubReportPdf(r: Report, date: (iso: string) => string): PdfDoc {
  const bearers = r.members.filter((m) => m.title && m.state === "member");
  return {
    filename: `${r.name} ${r.year}`,
    title: `${r.name}: yearly report`,
    meta: [`Academic year: ${r.year}`, r.teachers.length ? `Teacher in charge: ${r.teachers.join(", ")}` : ""],
    blocks: [
      { kind: "facts", items: [["Members", String(r.members.filter((m) => m.state === "member").length)], ["Meetings held", String(r.meetings.length)],
        ["Average attendance", r.average == null ? "-" : `${r.average}%`], ["Events", String(r.events.length)]] },
      ...(bearers.length ? [{ kind: "table" as const, heading: "Office bearers", headers: ["Title", "Name", "Class"], rows: bearers.map((m) => [m.title, m.name, m.cls]) }] : []),
      { kind: "table", heading: "Members", headers: ["Name", "Class", "Attended", "Left or removed"],
        rows: r.members.length ? r.members.map((m) => [m.name, m.cls, m.held ? `${m.came} of ${m.held}` : "-", m.state === "member" ? "" : "Yes"]) : [["No members", "", "", ""]] },
      { kind: "table", heading: "Meetings", headers: ["Date", "About", "Present"],
        rows: r.meetings.length ? r.meetings.map((m) => [date(m.date), m.topic, `${m.present} of ${m.total}`]) : [["No meetings", "", ""]] },
      ...(r.events.length ? [{ kind: "table" as const, heading: "Events", headers: ["Date", "Event"], rows: r.events.map((e) => [date(e.date), e.title]) }] : []),
      { kind: "signatures", labels: ["Teacher in charge", "Principal"] },
    ],
  };
}
