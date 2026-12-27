"use client";
import { useState } from "react";
import { PhotoUpload } from "@/components/photo-upload";
import { smallPhoto } from "@/lib/small-photo";
import { Checkbox, Icon } from "@/ui/kit";
import { signStudentPhoto, saveStudentPhoto, removeStudentPhoto, studentsByAdmission } from "@/app/dashboard/students/[id]/photo-actions";

// The office or class teacher sets a student's photo (printed on ID cards, report cards and admit cards).
export function StudentPhoto({ studentId, url, name, gender }: { studentId: number; url: string | null; name: string; gender?: string | null }) {
  return <PhotoUpload url={url} name={name} gender={gender} sign={(ct) => signStudentPhoto(studentId, ct)} save={(u) => saveStudentPhoto(studentId, u)} remove={() => removeStudentPhoto(studentId)} />;
}

// Many photos at once, each file named by the admission number (e.g. GFP260012.jpg).
export function PhotoBulkUpload() {
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const run = async (files: File[]) => {
    setBusy(true); setLog([]);
    const nameOf = (f: File) => f.name.replace(/\.[^.]+$/, "").trim().toUpperCase();
    // asked for 3,000 at a time, so a whole institution's photographs can be chosen at once
    const ids: Record<string, { id: number; hasPhoto: boolean }> = {};
    for (let i = 0; i < files.length; i += 3000) Object.assign(ids, await studentsByAdmission(files.slice(i, i + 3000).map(nameOf)));
    let done = 0, skipped = 0; const bad: string[] = [];
    for (const f of files) {
      const s = ids[nameOf(f)];
      if (!s) { bad.push(`${f.name}: no student with admission no. ${nameOf(f)}`); continue; }
      if (s.hasPhoto && !replace) { skipped++; continue; }
      if (!/^image\/(jpeg|png)$/.test(f.type) || f.size > 8 * 1024 * 1024) { bad.push(`${f.name}: use a JPEG or PNG under 8 MB`); continue; }
      const small = await smallPhoto(f);
      const t = await signStudentPhoto(s.id, small.type);
      if (!t.ok) { bad.push(`${f.name}: ${t.error}`); continue; }
      const put = await fetch(t.uploadUrl, { method: "PUT", body: small, headers: { "Content-Type": small.type } });
      if (!put.ok) { bad.push(`${f.name}: upload failed`); continue; }
      const r = await saveStudentPhoto(s.id, t.publicUrl);
      if (r.ok) done++; else bad.push(`${f.name}: ${r.error}`);
      setLog([`${done} saved so far`]);
    }
    setLog([`${done} photo${done === 1 ? "" : "s"} saved${skipped ? `, ${skipped} skipped (already have a photo)` : ""}.`, ...bad]);
    setBusy(false);
  };
  return (
    <div className="space-y-6">
      <p>Name each photo by the admission number, like GFP260012.jpg. JPEG or PNG, under 8 MB each.</p>
      <Checkbox label="Replace photos students already have" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
      <label className={`ct-btn ct-btn-primary cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}><Icon name="upload-simple" size={18} />{busy ? "Uploading" : "Choose the photos"}
        <input type="file" multiple className="sr-only" accept="image/jpeg,image/png" aria-label="Student photos" disabled={busy} onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) void run(fs); }} /></label>
      {log.length > 0 && <div className="space-y-3" role="status"><p className="font-semibold">{log[0]}</p>{log.length > 1 && <ul className="max-h-64 space-y-1.5 overflow-y-auto">{log.slice(1).map((l) => <li key={l}>{l}</li>)}</ul>}</div>}
    </div>
  );
}
