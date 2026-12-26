"use client";
// Classes and their sections: one table, a class opens in the side panel (its name and stage, whether it is the final class, and its
// sections with rename, delete and add). A class just added stays open so its sections can be added at once.
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Btn, IconBtn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { ConfirmDialog, SidePanel, Sign } from "@/ui/kit";
import { Notice, Records, useAct } from "@/components/student/records";
import { usePanelOpen } from "@/components/student/record-list";
import { LiveSwitch, PanelForm, SettingRow, SettingsHead } from "@/components/settings/kit";
import { addClass, updateClass, setExitClass, addSection, renameSection, deleteSection } from "@/app/dashboard/settings/classes/actions";

export type ClassRow = { id: number; name: string; level: number; stage: string; exitClass?: boolean; sections: { id: number; name: string; pupils: number }[] };
type Section = ClassRow["sections"][number];

// A stage is the school's own word; these four are offered as suggestions and stay stored in small letters, as before.
const STAGE_LABEL: Record<string, string> = { foundational: "Foundational", preparatory: "Preparatory", middle: "Middle", senior: "Senior" };
const stageWord = (stage: string) => STAGE_LABEL[stage] ?? stage;
const stageValue = (typed: string) => Object.keys(STAGE_LABEL).find((k) => k === typed.trim().toLowerCase()) ?? typed.trim();
// The usual NEP stage for a class level, used to pre-fill the form.
const stageFor = (level: number) => level <= 2 ? "foundational" : level <= 5 ? "preparatory" : level <= 8 ? "middle" : "senior";
const pupilsOf = (c: ClassRow) => c.sections.reduce((n, s) => n + s.pupils, 0);

export function ClassesAdmin({ classes, yearName }: { classes: ClassRow[]; yearName: string | null }) {
  const act = useAct();
  /** "add", or the level of a class: levels never change, so a class just added can be opened before its id is known */
  const [open, setOpen] = usePanelOpen<string>(useSearchParams().get("add") === "1" ? "add" : null);
  const show = (to: string | null) => { if (act.pending) return; act.setProblem(null); setOpen(to); };
  const used = new Set(classes.map((c) => c.level));
  const free = Array.from({ length: 12 }, (_, i) => i + 1).filter((l) => !used.has(l));
  const cls = classes.find((c) => String(c.level) === open);
  return (
    <>
      <SettingsHead title="Classes and subjects" actions={<Btn kind="primary" icon="plus" disabled={!free.length} aria-expanded={open === "add"} onClick={() => show("add")}>Add class</Btn>} />
      <Records art="no-students" title="Classes and sections" rows={classes} rowKey={(c) => String(c.level)} name={(c) => `Class ${c.name}`} page={20} none="No classes yet. Add the first one."
        open={cls ? open : null} onOpen={show}
        cols={[
          { head: "Class", cell: (c) => c.name, lead: true, width: "14%" },
          { head: "Sections", cell: (c) => c.sections.length ? c.sections.map((s) => s.name).join(", ") : "None yet", width: "34%" },
          { head: yearName ? `Students in ${yearName}` : "Students this year", cell: (c) => pupilsOf(c), align: "r" },
          { head: "Stage", cell: (c) => stageWord(c.stage) },
          { head: "Final class", cell: (c) => c.exitClass ? <Sign kind="ok" label="Final class" /> : "", align: "c" },
        ]} />
      <SidePanel open={open === "add" || !!cls} onClose={() => show(null)} title={cls ? `Class ${cls.name}` : "Add class"}>
        {cls ? <ClassPanel key={cls.id} cls={cls} act={act} />
          : open === "add" && <ClassForm free={free} top={Math.max(0, ...used)} act={act} save="Add class" onSave={(v) => act.run(() => addClass(v), () => setOpen(String(v.level)), `Class ${v.name.trim()} added. Now add its sections.`)} />}
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </>
  );
}

type Act = ReturnType<typeof useAct>;
function ClassForm({ initial, free, top = 0, act, save, onSave }: { initial?: ClassRow; free?: number[]; /** the highest level there is already */ top?: number; act: Act; save: string; onSave: (v: { name: string; level: number; stage: string }) => void }) {
  const first = initial?.level ?? free?.find((l) => l > top) ?? free?.[0] ?? 1;
  const [name, setName] = useState(initial?.name ?? "");
  const [level, setLevel] = useState(first);
  const [stage, setStage] = useState(stageWord(initial?.stage ?? stageFor(first)));
  const same = !!initial && initial.name === name && initial.stage === stageValue(stage);
  return (
    <PanelForm act={act} save={save} ready={!same} onSave={() => onSave({ name, level, stage: stageValue(stage) })}>
      <Field label="Class name" htmlFor="class-name"><Input id="class-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="VI" maxLength={20} required /></Field>
      <div className="grid grid-cols-2 gap-3">
        {initial ? <div><p className="kc-label mb-1 font-semibold">Level</p><p className="flex min-h-[46px] items-center tabular">{initial.level}</p></div> : (
          <Field label="Level" htmlFor="class-level">
            <Select id="class-level" required value={level} onChange={(e) => { const l = Number(e.target.value); setLevel(l); setStage(stageWord(stageFor(l))); }}>{(free ?? []).map((l) => <option key={l} value={l}>{l}</option>)}</Select>
          </Field>
        )}
        <Field label="Stage" htmlFor="class-stage">
          <Input id="class-stage" required value={stage} maxLength={40} onChange={(e) => setStage(e.target.value)} />
        </Field>
      </div>
      <div className="mt-2! flex flex-wrap gap-1.5" aria-label="Suggested stages">
        {Object.values(STAGE_LABEL).map((w) => <Btn key={w} size={28} aria-pressed={stage === w} onClick={() => setStage(w)}>{w}</Btn>)}
      </div>
      {!initial && <p className="text-[12.5px]">The level puts classes in order and cannot be changed later.</p>}
    </PanelForm>
  );
}

function ClassPanel({ cls, act }: { cls: ClassRow; act: Act }) {
  const [more, setMore] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Section | null>(null);
  const names = [...new Set(more.split(",").map((n) => n.trim()).filter(Boolean))];
  const add = () => act.run(async () => {
    for (const n of names) {
      const r = await addSection(cls.id, n);
      if (!r.ok) return { ok: false, error: `${n}: ${r.error}` };
    }
    return { ok: true };
  }, () => setMore(""), names.length === 1 ? `Section ${cls.name}-${names[0]} added` : `Sections ${names.map((n) => `${cls.name}-${n}`).join(", ")} added`);
  const askDelete = (s: Section) => {
    act.setProblem(null);
    if (s.pupils > 0) act.setProblem(`${s.pupils} ${s.pupils === 1 ? "student is" : "students are"} in ${cls.name}-${s.name} this year. Move them to another section first, then delete it.`);
    else setDeleting(s);
  };
  return (
    <div className="space-y-8">
      <section>
        <h3 className="t-h2 mb-3">Sections</h3>
        {cls.sections.length > 0 && (
          <ul className="mb-3 grid gap-2">
            {cls.sections.map((s) => (
              <li key={s.id} className="kc-sec flex min-h-[52px] items-center gap-2 rounded-[8px] bg-[#f4f4f4] py-1.5 pl-4 pr-2">
                {editing?.id === s.id ? (
                  <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => renameSection(s.id, editing.name), () => setEditing(null), `Section renamed to ${cls.name}-${editing.name.trim()}`); }}>
                    <Input aria-label={`New name for section ${cls.name}-${s.name}`} value={editing.name} onChange={(e) => setEditing({ id: s.id, name: e.target.value })} maxLength={20} required autoFocus className="h-9 min-w-0 flex-1" />
                    <Btn size={28} type="submit" disabled={act.pending || !editing.name.trim()}>Save</Btn>
                    <Btn size={28} kind="quiet" disabled={act.pending} onClick={() => setEditing(null)}>Cancel</Btn>
                  </form>
                ) : (
                  <>
                    <b className="w-20 truncate text-[14px] font-semibold">{cls.name}-{s.name}</b>
                    <span className="flex-1 text-[14px] tabular">{s.pupils} {s.pupils === 1 ? "student" : "students"}</span>
                    <IconBtn icon="pencil-simple" label={`Rename section ${cls.name}-${s.name}`} disabled={act.pending} onClick={() => { act.setProblem(null); setEditing({ id: s.id, name: s.name }); }} />
                    <IconBtn icon="trash" label={`Delete section ${cls.name}-${s.name}`} disabled={act.pending} onClick={() => askDelete(s)} />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (names.length) add(); }}>
          <div className="min-w-0 flex-1"><Field label="Add sections" htmlFor="new-sections"><Input id="new-sections" value={more} onChange={(e) => setMore(e.target.value)} placeholder="A, B, C" maxLength={80} /></Field></div>
          <Btn type="submit" icon="plus" disabled={act.pending || !names.length}>Add</Btn>
        </form>
      </section>
      <SettingRow label="Final class" help="Its students pass out at the end of the year. The highest class always does.">
        <LiveSwitch checked={!!cls.exitClass} label={`Class ${cls.name} is a final class`} save={(on) => setExitClass(cls.id, on)} />
      </SettingRow>
      <section>
        <h3 className="t-h2 mb-3">Name and stage</h3>
        <ClassForm key={`${cls.name}${cls.stage}`} initial={cls} act={act} save="Save" onSave={(v) => act.run(() => updateClass(cls.id, { name: v.name, stage: v.stage }), undefined, "Saved")} />
      </section>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={`Delete section ${cls.name}-${deleting?.name ?? ""}?`} confirm={`Delete ${cls.name}-${deleting?.name ?? ""}`} busy={act.pending} error={act.problem}
        onConfirm={() => deleting && act.run(() => deleteSection(deleting.id), () => setDeleting(null), `Section ${cls.name}-${deleting.name} deleted`)}>
        Its teachers and any empty exams are removed too.
      </ConfirmDialog>
    </div>
  );
}
