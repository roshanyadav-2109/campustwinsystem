"use client";
// What only staff have on "Who to contact": whether students see the faculty directory.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setFacultyDirectory } from "@/app/dashboard/contacts/actions";
import { Note } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";

export function DirectorySwitch({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mb-4 flex flex-wrap items-center gap-4">
      <Checkbox label="Students and parents see the faculty directory" checked={enabled} disabled={pending} onChange={(e) => {
        const on = e.target.checked;
        start(async () => { const r = await setFacultyDirectory(on); setMsg(r.ok ? { ok: true, text: on ? "Students and parents see it now" : "Hidden from students and parents" } : { ok: false, text: r.error }); router.refresh(); });
      }} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
