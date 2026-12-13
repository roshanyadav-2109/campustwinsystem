"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveFilePolicy } from "@/app/dashboard/settings/files/actions";
import { KINDS, KIND_LABEL, type Kind } from "@/lib/files/kinds";

type Policy = {
  kinds: Record<Kind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};

// Files are always kept in CampusTwin storage (our R2, separate for each institution; owner, 13 Dec 2026).
export function FileSettings({ policy, canStorage, canRules }: { policy: Policy; canStorage: boolean; canRules: boolean }) {
  const router = useRouter();
  const [kinds, setKinds] = useState(() => Object.fromEntries(KINDS.map((k) => [k, { on: policy.kinds[k]?.on ?? false, mb: String(policy.kinds[k]?.mb ?? 25) }])) as Record<Kind, { on: boolean; mb: string }>);
  const [maxFiles, setMaxFiles] = useState(String(policy.max_files));
  const [teacher, setTeacher] = useState(policy.teacher_files);
  const [student, setStudent] = useState(policy.student_files);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function save() {
    setMsg(null);
    start(async () => {
      const r = await saveFilePolicy({
        maxFiles: Number(maxFiles), teacherFiles: teacher, studentFiles: student,
        kinds: Object.fromEntries(KINDS.map((k) => [k, { on: kinds[k].on, mb: Number(kinds[k].mb) }])),
      });
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Who can attach files" />
        <CardBody className="space-y-2 pt-3 text-[14px] text-ink-900">
          <label className="flex items-center gap-2"><input type="checkbox" checked={teacher} disabled={!canRules || pending} onChange={(e) => setTeacher(e.target.checked)} /> Teachers attach files when they set homework</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={student} disabled={!canRules || pending} onChange={(e) => setStudent(e.target.checked)} /> Students and parents attach files when they hand homework in</label>
          <label className="flex items-center gap-2 pt-1">
            Files per hand-in, up to
            <Input required type="number" min={1} max={20} className="h-8 w-20" value={maxFiles} disabled={!canRules || pending} onChange={(e) => setMaxFiles(e.target.value)} aria-label="Files per hand-in" />
          </label>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Kinds of file and size limits" />
        <CardBody className="p-0">
          <ul className="divide-y divide-hair">
            {KINDS.map((k) => (
              <li key={k} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                <label className="flex items-center gap-2 text-[14px] text-ink-900">
                  <input type="checkbox" checked={kinds[k].on} disabled={!canRules || pending} onChange={(e) => setKinds({ ...kinds, [k]: { ...kinds[k], on: e.target.checked } })} />
                  {KIND_LABEL[k]}
                </label>
                <label className="flex items-center gap-2 text-[13px] text-ink-700">
                  Up to
                  <Input required={kinds[k].on} type="number" min={1} max={2048} className="h-8 w-24" value={kinds[k].mb} disabled={!canRules || pending || !kinds[k].on}
                    onChange={(e) => setKinds({ ...kinds, [k]: { ...kinds[k], mb: e.target.value } })} aria-label={`${KIND_LABEL[k]} size limit in MB`} />
                  MB each
                </label>
              </li>
            ))}
          </ul>
          <p className="border-t border-hair px-4 py-2.5 text-[12px] text-ink-500">Videos take a lot of space and count towards billed storage.</p>
        </CardBody>
      </Card>

      {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
      {(canRules || canStorage) && <Button onClick={save} disabled={pending}>{pending ? "Saving" : "Save file settings"}</Button>}
    </div>
  );
}
