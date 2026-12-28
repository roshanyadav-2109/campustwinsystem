"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Card, Chip, Clear, Fld, IconBtn, Note, RowBlock, RowGrid, Textarea, Track, Kv } from "@/ui/parts";
import { decideMarks } from "@/app/dashboard/marks/actions";
import { istShort } from "@/lib/ist";
import { StaffName } from "@/ui/student-name";

// The principal's list of marks waiting for release (schools, 0252).
export type PendingMarks = {
  id: number; name: string; date: string; max: number; section: string; subject: string; by: string | null; by_id?: number | null; at: string | null;
  entered: number; size: number; rows: { name: string; photo: string | null; gender: string | null; roll: number | null; value: string }[];
};

export function MarksApprovals({ items }: { items: PendingMarks[] }) {
  return (
    <Card title="Waiting" count={items.length} flush>
      {!items.length ? <div className="p-5"><Clear title="Nothing to approve" /></div> : items.map((m) => <Item key={m.id} m={m} />)}
    </Card>
  );
}

function Item({ m }: { m: PendingMarks }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const act = (release: boolean) => {
    setErr(null);
    start(async () => {
      const r = await decideMarks(m.id, release, release ? undefined : note);
      if (r.ok) router.refresh(); else setErr(r.error);
    });
  };
  return (
    <div className="shadow-[inset_0_-1px_0_var(--ct-line)] last:shadow-none">
      <RowBlock face={false} name={`${m.name} ${m.subject}`} className="max-sm:flex-wrap"
        chips={<Chip>{m.section}</Chip>}
        code={<><Kv k="Out of" v={m.max} /><Kv k="By" v={m.by && <StaffName id={m.by_id} name={m.by} size={20} />} /><Kv k="Sent" v={m.at ? istShort(m.at) : null} /></>}
        aside={
          <span className="flex flex-col items-end gap-1">
            <span className="tabular-nums">{m.entered}/{m.size}</span>
            <Track done={m.entered} total={m.size} className="w-20" />
          </span>
        }
        actions={<>
          <IconBtn icon={open ? "arrow-up" : "arrow-down"} label={open ? "Hide marks" : "See marks"} aria-expanded={open} onClick={() => setOpen((v) => !v)} />
          <Btn size={28} disabled={pending} aria-expanded={returning} onClick={() => setReturning((v) => !v)}>Return</Btn>
          <Btn size={28} icon="check" disabled={pending} onClick={() => act(true)}>{pending ? "Saving…" : "Release"}</Btn>
        </>} />
      {returning && (
        <div className="flex flex-col gap-3 px-5 pb-4 sm:flex-row sm:items-end">
          <Fld label="Note for teacher" htmlFor={`note-${m.id}`} className="min-w-0 flex-1">
            <Textarea id={`note-${m.id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Fld>
          <Btn disabled={pending} onClick={() => act(false)}>Send back</Btn>
        </div>
      )}
      {err && <div className="px-5 pb-4"><Note ok={false}>{err}</Note></div>}
      {open && (
        <div className="px-5 pb-5">
          <RowGrid cols={4}>
            {m.rows.map((r, i) => (
              <RowBlock key={i} name={r.name} photo={r.photo} gender={r.gender} faceSize={28} lead={r.roll ?? undefined}
                aside={<span className={r.value === "Absent" ? "text-[14px] font-normal text-[var(--ct-muted)]" : ""}>{r.value === "Absent" ? "AB" : r.value}</span>} />
            ))}
          </RowGrid>
        </div>
      )}
    </div>
  );
}
