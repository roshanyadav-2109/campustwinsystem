"use client";
// On the student's Courses page: the specialisation of their programme (1120) and the language they study (1121), where the
// programme has them. A choice is open while the office keeps it open; otherwise it is only shown.
import { useState } from "react";
import { FactsRow, StateButton } from "@/ui/kit";
import { Card } from "@/ui/parts";
import { Field, Select } from "@/components/ui/field";
import { chooseLanguage, chooseSpecialisation } from "@/app/dashboard/courses/choice-actions";
import { day, Line, Notice, useAct } from "./records";

export type MySpecialisation = { id: number | null; name: string | null; not_mine: number[]; options: { id: number; name: string; from_semester: number; until: string; left: number | null; courses: string[] }[] };
export type MyLanguage = { language: string | null; options: string[]; open: boolean };

export function CourseChoices({ studentId, specialisation: s, language: l }: { studentId: number; specialisation: MySpecialisation | null; language: MyLanguage | null }) {
  const act = useAct();
  const [spec, setSpec] = useState(s?.id && s.options.some((o) => o.id === s.id) ? s.id : 0);
  const [lang, setLang] = useState(l?.language ?? "");
  const [last, setLast] = useState<"spec" | "lang" | null>(null);
  const one = s?.options.find((o) => o.id === spec);
  const canSpec = !!s?.options.length, canLang = !!l?.open;
  const known = ([["Specialisation", !canSpec && s?.name], ["Language", !canLang && l?.language]] as [string, React.ReactNode][]).filter(([, v]) => !!v);
  if (!known.length && !canSpec && !canLang) return null;
  return (
    <div className="mb-9 space-y-6">
      {known.length > 0 && <FactsRow facts={known} className="lg:max-w-[700px]" />}
      {(canSpec || canLang) && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {canSpec && s && (
            <Card title="Your specialisation">
              <Field label="Specialisation" htmlFor="cc-spec"><Select id="cc-spec" required value={spec || ""} onChange={(e) => setSpec(Number(e.target.value))}><option value="" disabled>Choose</option>
                {s.options.map((o) => <option key={o.id} value={o.id} disabled={o.left === 0 && o.id !== s.id}>{o.name}{o.left === 0 && o.id !== s.id ? ", full" : ""}</option>)}</Select></Field>
              {one && <div className="mt-4 space-y-1">{one.courses.length > 0 && <p>Its courses: {one.courses.join(", ")}</p>}<p>You can change it until {day(one.until)}.</p></div>}
              {last === "spec" && act.problem && <Line bad>{act.problem}</Line>}
              <StateButton className="mt-5" state={act.pending && last === "spec" ? "working" : "ready"} ready="Save my specialisation" working="Saving" done="Saved" disabled={!spec || spec === s.id || act.pending} onClick={() => { setLast("spec"); act.run(() => chooseSpecialisation(studentId, spec)); }} />
            </Card>
          )}
          {canLang && l && (
            <Card title="Your language">
              <Field label="Language" htmlFor="cc-lang"><Select id="cc-lang" required value={lang} onChange={(e) => setLang(e.target.value)}><option value="" disabled>Choose</option>
                {[...new Set([...(l.language ? [l.language] : []), ...l.options])].map((x) => <option key={x} value={x}>{x}</option>)}</Select></Field>
              {last === "lang" && act.problem && <Line bad>{act.problem}</Line>}
              <StateButton className="mt-5" state={act.pending && last === "lang" ? "working" : "ready"} ready="Save my language" working="Saving" done="Saved" disabled={!lang || lang === l.language || act.pending} onClick={() => { setLast("lang"); act.run(() => chooseLanguage(studentId, lang)); }} />
            </Card>
          )}
        </div>
      )}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
