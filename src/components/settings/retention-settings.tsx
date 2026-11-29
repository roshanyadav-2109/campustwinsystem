"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { saveRetention, keepFiles, releaseHold } from "@/app/dashboard/settings/files/retention-actions";
import type { DueFile, Hold, Retention, RetentionMode } from "@/lib/files/retention";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (ymd: string) => { const [y, m, d] = ymd.split("-").map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const size = (b: number | null) => (b == null ? "" : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

function modes(higherEd: boolean, student: boolean): { v: RetentionMode; label: string }[] {
  return [
    { v: "forever", label: "Keep forever" },
    { v: "days", label: "Delete some days after the due date" },
    ...(higherEd ? [{ v: "semester_end" as const, label: "Delete when the semester ends" }] : []),
    { v: "session_end", label: higherEd ? "Delete when the academic year ends" : "Delete when the academic session ends" },
    ...(student ? [{ v: "student_left" as const, label: "Delete after the student leaves or graduates" }] : []),
  ];
}
const daysLabel = (m: RetentionMode) => (m === "days" ? "days after the due date" : m === "student_left" ? "days after leaving" : "extra days after that");

function Rule({ title, mode, days, setMode, setDays, opts, disabled }: {
  title: string; mode: RetentionMode; days: string; setMode: (m: RetentionMode) => void; setDays: (d: string) => void;
  opts: { v: RetentionMode; label: string }[]; disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink-900">
      <span className="w-40 shrink-0 font-medium">{title}</span>
      <Select className="h-9 w-80" value={mode} disabled={disabled} onChange={(e) => { const m = e.target.value as RetentionMode; setMode(m); if (m === "days" && Number(days) < 1) setDays("90"); }} aria-label={title}>
        {opts.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
      </Select>
      {mode !== "forever" && (
        <label className="flex items-center gap-2 text-[13px] text-ink-700">
          <Input type="number" min={mode === "days" ? 1 : 0} max={3650} className="h-9 w-24" value={days} disabled={disabled} onChange={(e) => setDays(e.target.value)} aria-label={`${title}: days`} />
          {daysLabel(mode)}
        </label>
      )}
    </div>
  );
}

/** How long homework files are kept, what is about to be deleted, and what is kept from deletion. */
export function RetentionSettings({ retention, holds, due, canEdit }: { retention: Retention; holds: Hold[]; due: DueFile[]; canEdit: boolean }) {
  const router = useRouter();
  const [tMode, setTMode] = useState<RetentionMode>(retention.teacher_mode);
  const [tDays, setTDays] = useState(String(retention.teacher_days));
  const [sMode, setSMode] = useState<RetentionMode>(retention.student_mode);
  const [sDays, setSDays] = useState(String(retention.student_days));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const groups = useMemo(() => {
    const m = new Map<string, DueFile[]>();
    for (const f of due) m.set(f.delete_after, [...(m.get(f.delete_after) ?? []), f]);
    return [...m.entries()];
  }, [due]);

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string) => {
    setMsg(null);
    start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  };
  const save = () => run(() => saveRetention({ teacherMode: tMode, teacherDays: Number(tDays) || 0, studentMode: sMode, studentDays: Number(sDays) || 0 }), "Saved. Files are never deleted without 14 days' notice to the principal and office.");

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="How long homework files are kept" />
        <CardBody className="space-y-3 pt-3">
          <Rule title="Teachers' files" mode={tMode} days={tDays} setMode={setTMode} setDays={setTDays} opts={modes(retention.higher_ed, false)} disabled={!canEdit || pending} />
          <Rule title="Handed-in files" mode={sMode} days={sDays} setMode={setSMode} setDays={setSDays} opts={modes(retention.higher_ed, true)} disabled={!canEdit || pending} />
          <p className="text-[12px] text-ink-500">
            Only the files are deleted. Marks, remarks and the record of who handed in what and when stay. Before anything is deleted, the principal and office are told 14 days ahead and can download files or keep them.
            Files in a Google Drive go to its bin, where they can be restored for 30 days.
          </p>
          {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
          {canEdit && <Button onClick={save} disabled={pending}>{pending ? "Saving" : "Save"}</Button>}
        </CardBody>
      </Card>

      {groups.length > 0 && (
        <Card>
          <CardHeader title="Files that will be deleted" />
          <CardBody className="space-y-4 pt-3">
            {groups.map(([date, files]) => (
              <div key={date}>
                <p className="mb-1.5 text-[14px] font-semibold text-ink-900">{files.length} {files.length === 1 ? "file" : "files"} will be deleted on {day(date)}</p>
                <ul className="divide-y divide-hair rounded-md border border-hair">
                  {files.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]">
                      <a href={`/api/files/homework/${f.id}?download=1`} className="min-w-0 max-w-[16rem] truncate font-medium text-[#0F6CBD] hover:underline">{f.name}</a>
                      <span className="text-ink-500">{size(f.size)}</span>
                      <span className="min-w-0 flex-1 truncate text-ink-700">{[f.class_section, f.homework, f.student ?? "Teacher's file"].filter(Boolean).join(" · ")}</span>
                      {canEdit && (
                        <span className="flex gap-3">
                          <button type="button" className="text-[#0F6CBD] hover:underline disabled:opacity-50" disabled={pending}
                            onClick={() => run(() => keepFiles({ homeworkId: f.homework_id }), "Every file of this homework will be kept.")}>Keep this homework</button>
                          {f.student_id != null && (
                            <button type="button" className="text-[#0F6CBD] hover:underline disabled:opacity-50" disabled={pending}
                              onClick={() => run(() => keepFiles({ studentId: f.student_id }), "Every file of this student will be kept.")}>Keep this student&apos;s files</button>
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      {holds.length > 0 && (
        <Card>
          <CardHeader title="Kept from deletion" />
          <CardBody className="p-0">
            <ul className="divide-y divide-hair">
              {holds.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                  <span className="min-w-0 flex-1 text-ink-900">{h.label}{h.reason ? <span className="text-ink-500"> · {h.reason}</span> : null}</span>
                  {canEdit && <button type="button" className="text-down hover:underline disabled:opacity-50" disabled={pending}
                    onClick={() => run(() => releaseHold(h.id), "The rule applies to these files again.")}>Stop keeping</button>}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
