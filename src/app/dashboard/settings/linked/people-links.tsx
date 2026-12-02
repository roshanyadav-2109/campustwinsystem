"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { savePeopleSettings, syncPeople } from "./people-actions";

// Settings for the people links (LINK-B, 0570-0576), shown under the generic Linked products list when a link is on.
type PLink = { key: string; name: string; enabled: boolean; on: boolean; settings?: Record<string, unknown> };
type Programme = { id: number; name: string };
export type HolidayChoices = { campuses: { id: number; name: string }[]; calendars: { id: number; name: string; is_default: boolean }[] };
type Res = { ok: true; message: string } | { ok: false; error: string };

const PEOPLE = ["campustwin_hr_staff", "campustwin_placement_students", "campustwin_alumni_graduates", "campustwin_hr_holidays"];
const sel = "h-8 rounded-sm border border-hair bg-surface px-2 text-[13px] text-ink-900";

export function PeopleLinks({ links, programmes, holidayChoices }: { links: PLink[]; programmes: Programme[]; holidayChoices?: HolidayChoices | null }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (p: Promise<Res>) => start(async () => { const r = await p; setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  const mine = links.filter((l) => PEOPLE.includes(l.key) && l.enabled);
  const byKey = Object.fromEntries(mine.map((l) => [l.key, l]));
  const plc = byKey.campustwin_placement_students;
  const alum = byKey.campustwin_alumni_graduates;
  const [years, setYears] = useState(String(plc?.settings?.years ?? "final"));
  const chosen0 = (plc?.settings?.programmes as number[] | undefined) ?? [];
  const [chosen, setChosen] = useState<number[]>(chosen0);
  const [verify, setVerify] = useState(String(alum?.settings?.verify ?? "office"));
  const [collegeSource, setCollegeSource] = useState(String(alum?.settings?.college_source ?? "convocation"));
  const hol = byKey.campustwin_hr_holidays;
  const [forStudents, setForStudents] = useState(Boolean(hol?.settings?.for_students ?? false));
  const [campusCal, setCampusCal] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries((hol?.settings?.campus_calendars as Record<string, number> | undefined) ?? {}).map(([k, v]) => [k, String(v)])));
  if (mine.length === 0) return null;
  const here = new Set(programmes.map((p) => p.id));
  const otherCampus = chosen0.filter((id) => !here.has(id));

  return (
    <div className="max-w-3xl space-y-4">
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13.5px] text-up" : "text-[13.5px] text-down"}>{msg.text}</p>}

      {byKey.campustwin_hr_staff && (
        <Card>
          <CardHeader title="Staff from HR" />
          <CardBody className="space-y-3">
            <p className="text-[13px] text-ink-500">Staff are linked to HR employees by employee code or the same sign-in. Others wait for the office to confirm. Name, phone, designation, department and leaving date then come from HR and show a &ldquo;from HR&rdquo; mark here.</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/dashboard/settings/linked/staff" className="inline-flex h-8 items-center rounded-sm border border-hair bg-panel px-3 text-[13px] text-ink-900 hover:bg-gold-100">Open staff matching</Link>
              <Button size="sm" variant="subtle" disabled={busy || !byKey.campustwin_hr_staff.on} onClick={() => run(syncPeople("campustwin_hr_staff"))}>Find matches and send departments</Button>
            </div>
          </CardBody>
        </Card>
      )}

      {plc && (
        <Card>
          <CardHeader title="Students to Placement" />
          <CardBody className="space-y-3">
            <label className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-900">
              Students who flow
              <select className={sel} value={years} onChange={(e) => setYears(e.target.value)}>
                <option value="final">Final year only</option>
                <option value="final_prefinal">Final and pre-final year (internships)</option>
                <option value="all">Every year</option>
              </select>
            </label>
            {programmes.length > 0 && (
              <fieldset className="space-y-1.5">
                <legend className="text-[13px] text-ink-500">Programmes at this campus (none ticked = all programmes)</legend>
                <div className="grid gap-1 sm:grid-cols-2">
                  {programmes.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-[13.5px] text-ink-900">
                      <input type="checkbox" checked={chosen.includes(p.id)}
                        onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.id] : c.filter((x) => x !== p.id)))} />
                      {p.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(savePeopleSettings(plc.key, plc.enabled, { ...(plc.settings ?? {}), years, programmes: [...otherCampus, ...chosen.filter((id) => here.has(id))] }))}>Save</Button>
              <Button size="sm" variant="subtle" disabled={busy || !plc.on} onClick={() => run(syncPeople(plc.key))}>Send students now</Button>
            </div>
            <p className="text-[12.5px] text-ink-500">Results go across each time they are published, with CGPA, backlogs and marks per term. Students who leave or graduate are updated in Placement.</p>
          </CardBody>
        </Card>
      )}

      {alum && (
        <Card>
          <CardHeader title="Graduates to Alumni" />
          <CardBody className="space-y-3">
            <label className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-900">
              New alumni records
              <select className={sel} value={verify} onChange={(e) => setVerify(e.target.value)}>
                <option value="office">Wait for the alumni office to verify</option>
                <option value="auto">Accept as institution records</option>
              </select>
            </label>
            <label className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-900">
              Colleges and universities send
              <select className={sel} value={collegeSource} onChange={(e) => setCollegeSource(e.target.value)}>
                <option value="convocation">Only students whose degree was conferred at convocation</option>
                <option value="any">Every student marked graduated</option>
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(savePeopleSettings(alum.key, alum.enabled, { ...(alum.settings ?? {}), verify, college_source: collegeSource }))}>Save</Button>
              <Button size="sm" variant="subtle" disabled={busy || !alum.on} onClick={() => run(syncPeople(alum.key))}>Send graduates now</Button>
            </div>
            <p className="text-[12.5px] text-ink-500">Email and phone go only when the student allowed it on their portfolio page.</p>
          </CardBody>
        </Card>
      )}

      {byKey.campustwin_hr_holidays && (
        <Card>
          <CardHeader title="Holidays from HR" />
          <CardBody className="space-y-3">
            <p className="text-[13px] text-ink-500">Holidays of HR&rsquo;s holiday calendar appear on the campus calendars. Change holidays in HR. A holiday that falls on an exam day is marked &ldquo;EXAM CLASH&rdquo;.</p>
            <label className="flex items-center gap-2 text-[13.5px] text-ink-900">
              <input type="checkbox" checked={forStudents} onChange={(e) => setForStudents(e.target.checked)} />
              These are holidays for students too (classes closed). Leave unticked to show them as staff holidays only.
            </label>
            {holidayChoices && holidayChoices.campuses.length > 0 && holidayChoices.calendars.length > 1 && (
              <fieldset className="space-y-1.5">
                <legend className="text-[13px] text-ink-500">HR calendar for each campus</legend>
                {holidayChoices.campuses.map((c) => (
                  <label key={c.id} className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink-900">
                    <span className="min-w-[160px]">{c.name}</span>
                    <select className={sel} value={campusCal[String(c.id)] ?? ""} onChange={(e) => setCampusCal((m) => ({ ...m, [String(c.id)]: e.target.value }))}>
                      <option value="">Same as the institution (default calendar)</option>
                      {holidayChoices.calendars.map((k) => <option key={k.id} value={k.id}>{k.name}{k.is_default ? " (default)" : ""}</option>)}
                    </select>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(savePeopleSettings(hol!.key, hol!.enabled, { ...(hol!.settings ?? {}), for_students: forStudents,
                campus_calendars: Object.fromEntries(Object.entries(campusCal).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) }))}>Save</Button>
              <Button size="sm" variant="subtle" disabled={busy || !byKey.campustwin_hr_holidays.on} onClick={() => run(syncPeople("campustwin_hr_holidays"))}>Bring holidays now</Button>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
