"use client";
// The report cards a parent or a student sees: one table, the marks of a card at the side, and the card itself as a PDF. The
// staff desk is in ./staff-desk.tsx.
import { useState } from "react";
import { useI18n } from "@/i18n/provider";
import { intlTag } from "@/i18n";
import { Button } from "@/components/ui/button";
import { FactsTable, Icon, SidePanel } from "@/ui/kit";
import { Notice, Records, useAct } from "@/components/student/records";
import { downloadPdf } from "@/lib/pdf";
import { reportCardPdf, type CardSnapshot } from "@/components/report-cards/pdf";
import { studentPhotos } from "@/app/dashboard/photos-action";
import { StudentName } from "@/ui/student-name";

const fmt = (v: number | null | undefined) => (v == null ? "" : Number.isInteger(v) ? String(v) : v.toFixed(1));
type Family = { id: number; studentId: number; snapshot: Record<string, unknown>; token: string; publishedAt: string };
type Card = Omit<Family, "snapshot"> & { s: CardSnapshot };
// a card says only what its scheme lets it say
const share = (s: CardSnapshot) => (s.percent != null && s.scheme.show_percent ? `${fmt(s.percent)}%` : "");
const grade = (s: CardSnapshot) => (s.grade && s.scheme.show_grades ? s.grade : "");

export function FamilyCards({ cards: given, chosen, none }: { cards: Family[]; /** the child the parent is looking at */ chosen?: number | null; none: string }) {
  const { locale } = useI18n();
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const base = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  const cards: Card[] = given.map(({ snapshot, ...c }) => ({ ...c, s: snapshot as unknown as CardSnapshot }));
  const date = (iso: string) => new Intl.DateTimeFormat(intlTag[locale], { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
  const kids = [...new Map(cards.map((c) => [c.studentId, c.s.student.name])).entries()];
  const download = (c: Card) => act.make(async () => {
    const pic = (await studentPhotos([c.studentId]))[c.studentId] ?? null;
    await downloadPdf(reportCardPdf(c.s, base + c.token, pic));
  });
  const shown = cards.find((c) => String(c.id) === open), s = shown?.s;

  return (
    <>
      <Records title="Report cards" rows={cards} rowKey={(c) => String(c.id)} name={(c) => `${c.s.term_name}, ${c.s.student.name}`} none={none}
        open={open} onOpen={(k) => setOpen((o) => (o === k ? null : k))}
        phone={(c) => ({ title: c.s.term_name, line: [kids.length > 1 && c.s.student.name, [c.s.class, c.s.year].filter(Boolean).join(", ")].filter(Boolean).join(", "), act: "View", chips: [share(c.s) && { text: String(share(c.s)) }, grade(c.s) && { text: `Grade ${grade(c.s)}` }, { text: date(c.publishedAt) }] })}
        filters={kids.length > 1 ? [{ key: "child", label: "Student", all: "All children", start: kids.some(([id]) => id === chosen) ? String(chosen) : "", options: kids.map(([id, label]) => ({ value: String(id), label })), test: (c, v) => String(c.studentId) === v }] : []}
        cols={[
          { head: "Report card", cell: (c) => c.s.term_name, lead: true },
          ...(kids.length > 1 ? [{ head: "Student", cell: (c: Card) => <StudentName id={c.studentId} name={c.s.student.name} />, width: "16%" }] : []),
          { head: "Class and year", cell: (c) => [c.s.class, c.s.year].filter(Boolean).join(", "), width: "16%" },
          ...(cards.some((c) => share(c.s)) ? [{ head: "Result", cell: (c: Card) => share(c.s), align: "c" as const, width: "10%" }] : []),
          ...(cards.some((c) => grade(c.s)) ? [{ head: "Grade", cell: (c: Card) => grade(c.s), align: "c" as const, width: "9%" }] : []),
          { head: "Published on", cell: (c) => date(c.publishedAt), width: "13%" },
        ]}
        act={{ head: "File", width: "168px", cell: (c) => <Button size="sm" variant="subtle" disabled={act.pending} aria-label={`Download PDF, ${c.s.term_name}, ${c.s.student.name}`} onClick={() => download(c)}><Icon name="download-simple" size={18} />Download PDF</Button> }} />
      <SidePanel open={!!shown} title={s?.term_name ?? ""} onClose={() => setOpen(null)}
        foot={shown && <Button disabled={act.pending} onClick={() => download(shown)}><Icon name="download-simple" size={18} />Download PDF</Button>}>
        {shown && s && <>
          <FactsTable facts={[["Student", <StudentName key="s" id={shown.studentId} name={s.student.name} />], ["Class", s.class], ["Year", s.year], ["Result", share(s)], ["Grade", grade(s)], ["Attendance", s.attendance && `${s.attendance.present}/${s.attendance.working} days`], ["Remark", s.remark], ["Published on", date(shown.publishedAt)]]} />
          <table className="kc-table mt-6 w-full text-left">
            <thead><tr><th scope="col">Subject</th>
              {s.scheme.show_marks && <th scope="col" className="text-center">Marks</th>}
              {s.scheme.show_percent && <th scope="col" className="text-center">%</th>}
              {s.scheme.show_grades && <th scope="col" className="text-center">Grade</th>}</tr></thead>
            <tbody>{s.subjects.map((x) => (
              <tr key={x.subject}><td>{x.subject}</td>
                {s.scheme.show_marks && <td className="whitespace-nowrap text-center tabular">{x.total == null ? "" : `${fmt(x.total)}/${fmt(x.max)}`}</td>}
                {s.scheme.show_percent && <td className="text-center tabular">{fmt(x.percent)}</td>}
                {s.scheme.show_grades && <td className="text-center">{x.grade}</td>}</tr>
            ))}</tbody>
          </table>
        </>}
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </>
  );
}
