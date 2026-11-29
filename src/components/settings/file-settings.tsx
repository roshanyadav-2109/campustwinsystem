"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveFilePolicy, disconnectDrive, loadStudentStorage, saveStudentStorage, type StudentStoragePolicy } from "@/app/dashboard/settings/files/actions";
import { KINDS, KIND_LABEL, type Kind } from "@/lib/files/kinds";

type Policy = {
  storage: "campustwin" | "google_drive";
  kinds: Record<Kind, { on: boolean; mb: number }>;
  max_files: number;
  teacher_files: boolean;
  student_files: boolean;
};

export function FileSettings({ policy, drive, canEdit, note }: {
  policy: Policy; drive: { connected: boolean; email?: string; broken?: string }; canEdit: boolean; note: { ok: boolean; text: string } | null;
}) {
  const router = useRouter();
  const [storage, setStorage] = useState(policy.storage);
  const [kinds, setKinds] = useState(() => Object.fromEntries(KINDS.map((k) => [k, { on: policy.kinds[k]?.on ?? false, mb: String(policy.kinds[k]?.mb ?? 25) }])) as Record<Kind, { on: boolean; mb: string }>);
  const [maxFiles, setMaxFiles] = useState(String(policy.max_files));
  const [teacher, setTeacher] = useState(policy.teacher_files);
  const [student, setStudent] = useState(policy.student_files);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(note);

  function save() {
    setMsg(null);
    start(async () => {
      const r = await saveFilePolicy({
        storage, maxFiles: Number(maxFiles), teacherFiles: teacher, studentFiles: student,
        kinds: Object.fromEntries(KINDS.map((k) => [k, { on: kinds[k].on, mb: Number(kinds[k].mb) }])),
      });
      setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }
  function disconnect() {
    setMsg(null);
    start(async () => {
      const r = await disconnectDrive();
      if (r.ok) { setStorage("campustwin"); setMsg({ ok: true, text: "Google Drive is disconnected. New files go to CampusTwin storage; files already in your Drive stay there." }); router.refresh(); }
      else setMsg({ ok: false, text: r.error });
    });
  }

  const option = (value: Policy["storage"], title: string, body: React.ReactNode, disabled?: boolean) => (
    <label className={`flex cursor-pointer gap-3 rounded-md border px-4 py-3 ${storage === value ? "border-[#0F6CBD] bg-[#F5F9FE]" : "border-hair bg-surface"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
      <input type="radio" name="storage" className="mt-1" checked={storage === value} disabled={!canEdit || disabled || pending} onChange={() => setStorage(value)} />
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold text-ink-900">{title}</span>
        <span className="block text-[13px] text-ink-700">{body}</span>
      </span>
    </label>
  );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Where files are kept" />
        <CardBody className="space-y-3 pt-3">
          {option("campustwin", "CampusTwin storage",
            "Files are kept safely by us, separate for your institution. Storage used is counted and billed with your plan.")}
          {option("google_drive", "Your institution's Google Drive",
            "Files go into a folder tree in your own Drive (year, class, section, subject, homework, student). You look after the Drive and its storage; there is no storage charge from us.",
            !drive.connected && storage !== "google_drive")}
          <div className="rounded-md border border-hair bg-[#fafafa] px-4 py-3 text-[13px] text-ink-700">
            {drive.connected ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>Google Drive connected{drive.email ? <> as <span className="font-medium text-ink-900">{drive.email}</span></> : null}. CampusTwin can only see the files and folders it makes there.</span>
                {canEdit && <Button size="sm" variant="ghost" disabled={pending} onClick={disconnect}>Disconnect</Button>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{drive.broken ?? "Google Drive is not connected. Use an account of your institution (a Google Workspace account is best), not a personal one."}</span>
                {canEdit && <a href="/api/drive/connect/start" className="inline-flex h-8 items-center rounded-sm border border-hair bg-surface px-3 text-[13px] font-medium text-ink-900 hover:bg-[#f5f5f5]">{drive.broken ? "Reconnect Google Drive" : "Connect Google Drive"}</a>}
              </div>
            )}
          </div>
        </CardBody>
      </Card>

      <StudentStorageCard canEdit={canEdit} />

      <Card>
        <CardHeader title="Who can attach files" />
        <CardBody className="space-y-2 pt-3 text-[14px] text-ink-900">
          <label className="flex items-center gap-2"><input type="checkbox" checked={teacher} disabled={!canEdit || pending} onChange={(e) => setTeacher(e.target.checked)} /> Teachers attach files when they set homework</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={student} disabled={!canEdit || pending} onChange={(e) => setStudent(e.target.checked)} /> Students and parents attach files when they hand homework in</label>
          <label className="flex items-center gap-2 pt-1">
            Files per hand-in, up to
            <Input type="number" min={1} max={20} className="h-8 w-20" value={maxFiles} disabled={!canEdit || pending} onChange={(e) => setMaxFiles(e.target.value)} aria-label="Files per hand-in" />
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
                  <input type="checkbox" checked={kinds[k].on} disabled={!canEdit || pending} onChange={(e) => setKinds({ ...kinds, [k]: { ...kinds[k], on: e.target.checked } })} />
                  {KIND_LABEL[k]}
                </label>
                <label className="flex items-center gap-2 text-[13px] text-ink-700">
                  Up to
                  <Input type="number" min={1} max={2048} className="h-8 w-24" value={kinds[k].mb} disabled={!canEdit || pending || !kinds[k].on}
                    onChange={(e) => setKinds({ ...kinds, [k]: { ...kinds[k], mb: e.target.value } })} aria-label={`${KIND_LABEL[k]} size limit in MB`} />
                  MB each
                </label>
              </li>
            ))}
          </ul>
          <p className="border-t border-hair px-4 py-2.5 text-[12px] text-ink-500">Videos take a lot of space. On CampusTwin storage they count towards the storage you are billed for.</p>
        </CardBody>
      </Card>

      {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
      {canEdit && <Button onClick={save} disabled={pending}>{pending ? "Saving" : "Save file settings"}</Button>}
    </div>
  );
}

// Where students' and parents' hand-ins go: their own Google Drive (connected from the homework page; anyone not
// connected uses the institution's storage), or always the institution's storage. Saved on its own.
function StudentStorageCard({ canEdit }: { canEdit: boolean }) {
  const [pol, setPol] = useState<StudentStoragePolicy | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { let live = true; loadStudentStorage().then((p) => { if (live) setPol(p); }); return () => { live = false; }; }, []);
  if (!pol) return null;
  const save = (next: StudentStoragePolicy) => {
    setPol(next); setMsg(null);
    start(async () => { const r = await saveStudentStorage(next); setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); });
  };
  const option = (value: StudentStoragePolicy["student_storage"], title: string, body: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-md border px-4 py-3 ${pol.student_storage === value ? "border-[#0F6CBD] bg-[#F5F9FE]" : "border-hair bg-surface"}`}>
      <input type="radio" name="student-storage" className="mt-1" checked={pol.student_storage === value} disabled={!canEdit || pending}
        onChange={() => save({ ...pol, student_storage: value })} />
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold text-ink-900">{title}</span>
        <span className="block text-[13px] text-ink-700">{body}</span>
      </span>
    </label>
  );
  return (
    <Card>
      <CardHeader title="Where students' hand-ins go" />
      <CardBody className="space-y-3 pt-3">
        {option("own_drive", "The student's own Google Drive",
          "A student or parent connects their Google account next to the upload button. Their files go to a CampusTwin folder in their Drive, by child, year, class, subject and homework. Anyone who has not connected uses the storage above.")}
        {option("institution", "The storage above",
          "Every hand-in goes where the institution's files are kept.")}
        <label className="flex items-start gap-2 text-[14px] text-ink-900">
          <input type="checkbox" className="mt-1" checked={pol.keep_copy_after_check} disabled={!canEdit || pending || pol.student_storage !== "own_drive"}
            onChange={(e) => save({ ...pol, keep_copy_after_check: e.target.checked })} />
          <span>
            Keep a school copy once the teacher has checked it
            <span className="block text-[13px] text-ink-500">The student owns the file in their Drive and could delete it. A copy kept in your storage stays for re-checks and records; it counts towards the storage you are billed for.</span>
          </span>
        </label>
        {msg && <p className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
