"use client";
// Things the institution has given this staff member (assets, 1140). Returning one is asked here; the person in charge of it
// accepts it or sends it back in Eternity Operations.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fld, Note, Textarea } from "@/ui/parts";
import { StateButton } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";

export type Thing = { id: number; code: string; name: string; category: string | null; ask: { status: string; note: string | null; reply: string | null; at: string; photos: number } | null };
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const state = (t: Thing) => (t.ask?.status === "asked" ? "Return asked" : t.ask?.status === "sent_back" ? "Return sent back" : "With you");

export function MyThings({ rows }: { rows: Thing[] }) {
  return (
    <div className="mb-9">
      <Records label="Things given to me" title="Things given to me" none="Nothing is with you." size={10}
        columns={[{ label: "Thing" }, { label: "Tag", width: "18%" }, { label: "Kind", width: "22%" }, { label: "Status", width: "19%" }]}
        rows={rows.map((t) => ({
          id: t.id, name: t.name, cells: [t.name, t.code, t.category ?? "", state(t)],
          body: (
            <>
              <Facts facts={[["Status", state(t)], ["Tag", t.code], ["Kind", t.category], ["Your note", t.ask?.status !== "accepted" && t.ask?.note],
                ["Why it was sent back", t.ask?.status === "sent_back" && t.ask.reply], ["Pictures sent", t.ask?.status === "asked" && t.ask.photos > 0 && t.ask.photos]]} />
              {t.ask?.status !== "asked" && <ReturnForm id={t.id} />}
            </>
          ),
        }))} />
    </div>
  );
}

function ReturnForm({ id }: { id: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bad = photos.length > 3 ? "Add at most 3 pictures." : photos.some((p) => !TYPES.includes(p.type) || p.size > 4 * 1024 * 1024) ? "Use JPEG, PNG or WebP pictures up to 4 MB each." : null;
  const send = async () => {
    setBusy(true); setError(null);
    const body = new FormData();
    body.set("asset", String(id)); body.set("note", note);
    photos.forEach((p) => body.append("photo", p));
    const r = await fetch("/api/things/return", { method: "POST", body }).then((x) => x.json() as Promise<{ ok: boolean; error?: string }>).catch(() => ({ ok: false, error: "Not sent. Try again." }));
    setBusy(false);
    if (r.ok) router.refresh(); else setError(r.error ?? "Not sent. Try again.");
  };
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (!bad && !busy) send(); }}>
      <Fld label="Note" htmlFor={`rt-${id}`}><Textarea id={`rt-${id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
      <Fld label="Pictures, up to 3" htmlFor={`rp-${id}`} error={bad}><input id={`rp-${id}`} type="file" multiple accept={TYPES.join(",")} className="block min-h-10 w-full text-[14px]" onChange={(e) => setPhotos(Array.from(e.target.files ?? []))} /></Fld>
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Ask to return" working="Sending" done="Sent" disabled={!!bad} />
      {error && <Note ok={false}>{error}</Note>}
    </form>
  );
}
