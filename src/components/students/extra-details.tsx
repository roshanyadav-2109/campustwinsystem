"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { Input } from "@/components/ui/field";
import { saveExtra, staffExtras } from "@/app/dashboard/settings/import/actions";
import type { ExtraDetail } from "@/lib/data/extras";

// What a person's record held in the institution's earlier software and we have no field of our own for.
export function ExtraDetails({ rows, canEdit, onChanged }: { rows: ExtraDetail[]; canEdit: boolean; onChanged?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!rows.length) return null;
  const groups = [...new Set(rows.map((r) => r.entry))];
  const save = (id: number, value: string) => start(async () => {
    const res = await saveExtra(id, value);
    if (!res.ok) { setProblem(res.error); return; }
    setOpen(null); setProblem(null);
    if (onChanged) onChanged(); else router.refresh();
  });
  return (
    <section aria-label="From your earlier software" className="mb-8">
      <h2 className="ct-h2 mb-3">From your earlier software</h2>
      {problem && <p role="alert" className="kc-warn mb-3">{problem}</p>}
      {groups.map((g) => (
        <div key={g} className="mb-4">
          {g && !g.startsWith("Line ") && <h3 className="mb-2 font-medium text-ink-900">{g}</h3>}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.filter((r) => r.entry === g).map((r) => (
              <div key={r.id} className="min-w-0">
                <dt className="text-[12.5px]">{r.heading}</dt>
                {open === r.id ? (
                  <dd className="flex flex-wrap items-center gap-2">
                    <Input aria-label={r.heading} value={text} onChange={(e) => setText(e.target.value)} />
                    <Btn size={28} disabled={pending || !text.trim()} onClick={() => save(r.id, text)}>Save</Btn>
                    <Btn size={28} kind="quiet" disabled={pending} onClick={() => save(r.id, "")}>Remove</Btn>
                    <Btn size={28} kind="quiet" disabled={pending} onClick={() => setOpen(null)}>Cancel</Btn>
                  </dd>
                ) : (
                  <dd className="flex items-start gap-2 text-ink-900">
                    <span className="min-w-0 break-words">{r.value}</span>
                    {canEdit && <Btn size={28} kind="quiet" aria-label={`Change ${r.heading}`} onClick={() => { setOpen(r.id); setText(r.value); setProblem(null); }}>Change</Btn>}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        </div>
      ))}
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
