"use client";
// Linked products: each link is one row with its switch; a link that is on and has choices opens them at the side.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Checkbox, Radio } from "@/ui/kit";
import { Field, Select } from "@/components/ui/field";
import { FactBlocks, None, PanelButton } from "@/components/student/record-list";
import { day, Notice, useAct } from "@/components/student/records";
import { LiveSwitch, PanelForm, Problem, SettingRow, SettingRows, SettingsHead, Views } from "@/components/settings/kit";
import { setLink, attachAccount } from "./actions";
import { savePeopleSettings, syncPeople } from "./people-actions";

type Link = { key: string; name: string; description: string; other: string; other_name: string; other_subscribed: boolean; enabled: boolean; on: boolean; updated_at: string | null; updated_by: string | null; settings?: Record<string, unknown> };
type Offer = { id: string; name: string; products: string[] };
export type LinkPanel = { can_manage: boolean; account?: { id: string; name: string; orgs: number }; products?: string[]; links?: Link[]; offers?: Offer[] };
type Programme = { id: number; name: string };
export type HolidayChoices = { campuses: { id: number; name: string }[]; calendars: { id: number; name: string; is_default: boolean }[] };
type Act = ReturnType<typeof useAct>;

const PRODUCT_NAME: Record<string, string> = {
  campustwin: "CampusTwin", hr: "Eternity HR", finance: "Eternity Finance", desk: "Eternity Desk",
  alumni: "Eternity Alumni", placement: "Eternity Placement", ops: "Eternity Operations",
};
const names = (list: string[]) => list.map((p) => PRODUCT_NAME[p] ?? p).join(", ");

export function LinkedPage({ panel, programmes, holidayChoices }: { panel: LinkPanel; programmes: Programme[]; holidayChoices: HolidayChoices | null }) {
  const act = useAct();
  const links = panel.links ?? [], offers = panel.offers ?? [];
  return (
    <div>
      <SettingsHead title="Linked products" />
      <Views label="Linked products" items={[
        { id: "links", label: "Links", body: links.length === 0 ? <None>No product links yet. You&apos;ll see them here as they launch.</None> : (
          <SettingRows label="Links">
            {links.map((l) => (
              <SettingRow key={l.key} label={l.name} help={[l.description, l.enabled && !l.on ? `Waiting for ${l.other_name}.` : "", l.updated_by ? `Last changed by ${l.updated_by} on ${day(l.updated_at)}.` : ""].filter(Boolean).join(" ")}>
                {l.enabled && <Choices l={l} act={act} programmes={programmes} holidays={holidayChoices} />}
                {l.enabled || l.other_subscribed ? (
                  <LiveSwitch checked={l.enabled} label={l.name} save={(on) => setLink(l.key, on)} askOff={{ title: `Turn off ${l.name}?`, text: `CampusTwin and ${l.other_name} then work apart. Nothing more passes between them.`, confirm: "Turn off" }} />
                ) : <span>Needs {l.other_name}</span>}
              </SettingRow>
            ))}
          </SettingRows>
        ) },
        { id: "products", label: "Your products", body: (
          <div className="grid gap-9">
            <FactBlocks facts={[["Institution", panel.account?.name], ["Products", names(panel.products ?? []) || "None"]]} />
            {offers.length > 0 && (
              <SettingRows title="Your other Eternity accounts">
                {offers.map((o) => <SettingRow key={o.id} label={o.name} help={names(o.products) || "No products yet"}><Btn disabled={act.pending} onClick={() => act.run(() => attachAccount(o.id))}>Join this account</Btn></SettingRow>)}
                <p className="mt-2">Join an account to link its products. Each keeps its own data.</p>
                <Problem act={act} />
              </SettingRows>
            )}
          </div>
        ) },
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

type Of = { l: Link; act: Act };
function Choices({ l, act, programmes, holidays }: Of & { programmes: Programme[]; holidays: HolidayChoices | null }) {
  if (l.key === "campustwin_hr_staff") return <Btn href="/dashboard/settings/linked/staff">Match staff</Btn>;
  const body = l.key === "campustwin_placement_students" ? <Placement l={l} act={act} programmes={programmes} />
    : l.key === "campustwin_alumni_graduates" ? <Alumni l={l} act={act} /> : l.key === "campustwin_hr_holidays" ? <Holidays l={l} act={act} choices={holidays} /> : null;
  return body && <PanelButton kind="secondary" label="Choices" title={l.name}>{body}</PanelButton>;
}
const Send = ({ l, act, children }: Of & { children: React.ReactNode }) => <Btn disabled={act.pending || !l.on} onClick={() => act.run(() => syncPeople(l.key))}>{children}</Btn>;

function Placement({ l, act, programmes }: Of & { programmes: Programme[] }) {
  const [years, setYears] = useState(String(l.settings?.years ?? "final"));
  const chosen0 = (l.settings?.programmes as number[] | undefined) ?? [];
  const [chosen, setChosen] = useState<number[]>(chosen0);
  const here = new Set(programmes.map((p) => p.id));
  const otherCampus = chosen0.filter((id) => !here.has(id));
  return (
    <PanelForm act={act} save="Save" more={<Send l={l} act={act}>Send students now</Send>}
      onSave={() => act.run(() => savePeopleSettings(l.key, l.enabled, { ...(l.settings ?? {}), years, programmes: [...otherCampus, ...chosen.filter((id) => here.has(id))] }))}>
      <fieldset><legend className="kc-label mb-2 font-semibold">Which students are sent</legend>
        {[["final", "Final year only"], ["final_prefinal", "Final year and the year before, for internships"], ["all", "Every year"]].map(([v, label]) => <Radio key={v} className="flex" name="pl-years" label={label} checked={years === v} onChange={() => setYears(v)} />)}
      </fieldset>
      {programmes.length > 0 && (
        <fieldset><legend className="kc-label mb-2 font-semibold">Programmes at this campus</legend><p className="mb-2">None ticked means all of them.</p>
          {programmes.map((p) => <Checkbox key={p.id} className="flex" label={p.name} checked={chosen.includes(p.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.id] : c.filter((x) => x !== p.id)))} />)}
        </fieldset>
      )}
      <p>Results are sent each time they are published, with CGPA, backlogs and the marks of each term. Placement also hears who left or graduated.</p>
    </PanelForm>
  );
}

function Alumni({ l, act }: Of) {
  const [verify, setVerify] = useState(String(l.settings?.verify ?? "office"));
  const [source, setSource] = useState(String(l.settings?.college_source ?? "convocation"));
  return (
    <PanelForm act={act} save="Save" more={<Send l={l} act={act}>Send graduates now</Send>} onSave={() => act.run(() => savePeopleSettings(l.key, l.enabled, { ...(l.settings ?? {}), verify, college_source: source }))}>
      <fieldset><legend className="kc-label mb-2 font-semibold">New alumni records</legend>
        <Radio className="flex" name="al-v" label="Wait for the alumni office to check them" checked={verify === "office"} onChange={() => setVerify("office")} />
        <Radio className="flex" name="al-v" label="Accept them as records of the institution" checked={verify === "auto"} onChange={() => setVerify("auto")} />
      </fieldset>
      <fieldset><legend className="kc-label mb-2 font-semibold">Colleges and universities send</legend>
        <Radio className="flex" name="al-s" label="Only students whose degree was given at convocation" checked={source === "convocation"} onChange={() => setSource("convocation")} />
        <Radio className="flex" name="al-s" label="Every student marked graduated" checked={source === "any"} onChange={() => setSource("any")} />
      </fieldset>
      <p>Email and phone go only when the student allowed it on their portfolio page.</p>
    </PanelForm>
  );
}

function Holidays({ l, act, choices }: Of & { choices: HolidayChoices | null }) {
  const [forStudents, setForStudents] = useState(Boolean(l.settings?.for_students ?? false));
  const [cal, setCal] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries((l.settings?.campus_calendars as Record<string, number> | undefined) ?? {}).map(([k, v]) => [k, String(v)])));
  return (
    <PanelForm act={act} save="Save" more={<Send l={l} act={act}>Bring holidays now</Send>}
      onSave={() => act.run(() => savePeopleSettings(l.key, l.enabled, { ...(l.settings ?? {}), for_students: forStudents, campus_calendars: Object.fromEntries(Object.entries(cal).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) }))}>
      <Checkbox className="flex" label="Students have these holidays too" help="Classes are closed. Without it they show as staff holidays only." checked={forStudents} onChange={(e) => setForStudents(e.target.checked)} />
      {choices && choices.campuses.length > 0 && choices.calendars.length > 1 && choices.campuses.map((c) => (
        <Field key={c.id} label={`HR calendar for ${c.name}`} htmlFor={`hol-${c.id}`}>
          <Select id={`hol-${c.id}`} value={cal[String(c.id)] ?? ""} onChange={(e) => setCal((m) => ({ ...m, [String(c.id)]: e.target.value }))}><option value="">The usual one of the institution</option>{choices.calendars.map((k) => <option key={k.id} value={k.id}>{k.name}{k.is_default ? " (the usual one)" : ""}</option>)}</Select>
        </Field>
      ))}
      <p>Holidays from HR show on the campus calendars. Change them in HR. One that falls on an exam day is marked EXAM CLASH.</p>
    </PanelForm>
  );
}
