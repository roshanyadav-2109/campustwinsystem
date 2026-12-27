"use client";
import { Fragment, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { FactsTable } from "@/ui/kit";
import { Input } from "@/components/ui/field";
import { saveExtra, staffExtras } from "@/app/dashboard/settings/import/actions";
import type { ExtraDetail } from "@/lib/data/extras";

// What a person's record held in the institution's earlier software and we have no field of our own for.
export function ExtraDetails({ rows, canEdit, onChanged }: { rows: ExtraDetail[]; canEdit: boolean; onChanged?: () => void }) {
  const router = useRouter();
  const [text, setText] = useState<Record<number, string> | null>(null); // the values while the office corrects them
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!rows.length) return null;
  const groups = [...new Set(rows.map((r) => r.entry))];
  const save = () => start(async () => {
    for (const r of rows) {
      const v = (text?.[r.id] ?? r.value).trim();
      if (v === r.value) continue;
      const res = await saveExtra(r.id, v);
      if (!res.ok) { setProblem(res.error); return; }
    }
    setText(null); setProblem(null);
    if (onChanged) onChanged(); else router.refresh();
  });
  return (
    <section aria-label="From your earlier software" className="mb-8 break-inside-avoid">
      <div className="mb-3 flex items-center gap-3">
        <h2 className="ct-h2 mr-auto">From your earlier software</h2>
        {canEdit && !text && <Btn size={28} icon="edit" onClick={() => { setProblem(null); setText({}); }}>Edit</Btn>}
      </div>
      {groups.map((g) => (
        <Fragment key={g}>
          {g && !g.startsWith("Line ") && <h3 className="mb-2 mt-3 font-medium text-ink-900">{g}</h3>}
          <FactsTable facts={rows.filter((r) => r.entry === g).map((r) => [r.heading, text
            ? <Input key={r.id} aria-label={r.heading} maxLength={4000} value={text[r.id] ?? r.value} onChange={(e) => setText({ ...text, [r.id]: e.target.value })} /> : r.value])} />
        </Fragment>
      ))}
      {text && <p className="mt-2">Empty one to remove it.</p>}
      {problem && <p role="alert" className="kc-warn mt-3">{problem}</p>}
      {text && <div className="mt-3 flex gap-2"><Btn kind="primary" disabled={pending} onClick={save}>Save</Btn><Btn disabled={pending} onClick={() => { setText(null); setProblem(null); }}>Cancel</Btn></div>}
    </section>
  );
}

/** The same section in a staff member's side panel, read when the panel opens. */
export function StaffExtraDetails({ id }: { id: number }) {
  const [data, setData] = useState<{ id: number; rows: ExtraDetail[]; canEdit: boolean } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let on = true;
    void staffExtras(id).then((r) => { if (on) setData({ id, ...r }); });
    return () => { on = false; };
  }, [id, again]);
  return data?.id === id ? <ExtraDetails rows={data.rows} canEdit={data.canEdit} onChanged={() => setAgain((n) => n + 1)} /> : null;
}
