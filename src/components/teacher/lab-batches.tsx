"use client";
// The class teacher's set-up at a college: which lab batch each student is in.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBatches } from "@/app/dashboard/lectures/actions";
import { Face, Btn, Empty, Input, Select } from "@/ui/parts";
import { Icon, StateButton } from "@/ui/kit";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import tb from "./teacher.module.css";

export function LabBatches({ sectionId, roster, batches }: { sectionId: number; roster: { id: number; name: string; roll: number | null; photo?: string | null; gender?: string | null }[]; batches: { label: string; ids: number[] }[] }) {
  const [labels, setLabels] = useState<string[]>(batches.length ? batches.map((b) => b.label) : ["B1", "B2"]);
  const [member, setMember] = useState<Record<number, string>>(Object.fromEntries(batches.flatMap((b) => b.ids.map((id) => [id, b.label]))));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const names = labels.filter(Boolean);
  const touch = () => { setDirty(true); setMsg(null); };
  const rename = (i: number, v: string) => {
    touch();
    setMember(Object.fromEntries(Object.entries(member).map(([id, l]) => [id, l && l === labels[i] ? v : l]))); // the students stay in a batch that gets a new name
    setLabels(labels.map((x, j) => (j === i ? v : x)));
  };
  if (!roster.length) return <Empty art="no-students" icon="students" title="No students yet" />;
  return (
    <>
      <UnsavedGuard dirty={dirty} what="lab batches" />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {labels.map((l, i) => <Input key={i} className="w-28!" aria-label={`Batch ${i + 1} name`} value={l} onChange={(e) => rename(i, e.target.value)} />)}
        <Btn icon="new" onClick={() => { touch(); setLabels([...labels, `B${labels.length + 1}`]); }}>Add a batch</Btn>
      </div>
      <table className={`kc-stick w-full text-left ${tb.table}`}>
        <thead><tr><th className="w-px whitespace-nowrap">Roll</th><th>Student</th><th className="lg:w-[260px]">Batch</th></tr></thead>
        <tbody>{roster.map((r) => (
          <tr key={r.id}>
            <td className="tabular-nums">{r.roll ?? ""}</td><th scope="row" className="font-normal"><span className="flex items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} size={28} />{r.name}</span></th>
            <td><Select aria-label={`Batch of ${r.name}`} value={member[r.id] ?? ""} onChange={(e) => { touch(); setMember({ ...member, [r.id]: e.target.value }); }}>
              <option value="">None</option>{names.map((l) => <option key={l} value={l}>{l}</option>)}</Select></td>
          </tr>
        ))}</tbody>
      </table>
      <div className={`kc-save ${tb.save}`} role="region" aria-label="Save batches">
        <p aria-live="polite" className={msg && !msg.ok ? "kc-warn" : undefined}>{msg ? <>{!msg.ok && <Icon name="warning-circle" size={18} />}{msg.text}</> : names.map((l) => `${l}: ${roster.filter((r) => member[r.id] === l).length}`).join(", ")}</p>
        <StateButton state={pending ? "working" : msg?.ok ? "done" : "ready"} ready="Save batches" working="Saving" done="Saved" onClick={() => start(async () => {
          const r = await saveBatches(sectionId, names.map((l) => ({ label: l, students: roster.filter((x) => member[x.id] === l).map((x) => x.id) })));
          setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error });
          if (r.ok) setDirty(false);
          router.refresh();
        })} />
      </div>
    </>
  );
}
