/* eslint-disable @next/next/no-img-element -- local preview of a picked file (blob URL) */
"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FilePick } from "@/components/student/file-pick";
import { Btn, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, Choices } from "@/ui/kit";
import { useT } from "@/i18n/provider";
import type { SectionOpt } from "@/lib/data/scope";
import { createAnnouncement, signAnnouncementUpload } from "@/app/dashboard/announcements/actions";
import { emptyChoices, type NoticeChoices } from "@/lib/notice-types";
import { NoticeOptions } from "./notice-options";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

// sectionsLabel: at colleges and universities an in-charge sees "My batch"; the office sees "Choose batches".
export function AnnouncementForm({ sections, allowSchool, sectionsLabel, colleges }: { sections: SectionOpt[]; allowSchool: boolean; sectionsLabel?: string; colleges?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"school" | "sections">(allowSchool ? "school" : "sections");
  // A teacher with a single section has nothing to choose; start with it ticked.
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(sections.length === 1 ? [sections[0].id] : []));
  const [choices, setChoices] = useState<NoticeChoices>(emptyChoices);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [stage, setStage] = useState<"idle" | "uploading" | "saving">("idle");
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Sections grouped by class, in class order, for the tick list.
  const classes = useMemo(() => {
    const m = new Map<number, { id: number; name: string; level: number; sections: SectionOpt[] }>();
    for (const s of sections) {
      const c = m.get(s.class_id) ?? { id: s.class_id, name: s.class_name, level: s.class_level, sections: [] };
      c.sections.push(s);
      m.set(s.class_id, c);
    }
    return [...m.values()].sort((a, b) => a.level - b.level);
  }, [sections]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function toggleClass(ids: number[], on: boolean) {
    setChosen((cur) => { const n = new Set(cur); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  }

  function pickFile(f: File | null) {
    setErr(null);
    if (!f) return;
    if (!f.type.startsWith("image/")) { setErr(t("announce.imageWrongType")); return; }
    if (f.size > MAX_IMAGE_BYTES) { setErr(t("announce.imageTooBig")); return; }
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }
  function removeFile() {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null); setPreview(null);
  }

  // Straight from this browser to Cloudinary with a one-time server signature.
  async function uploadImage(f: File): Promise<string> {
    const ticket = await signAnnouncementUpload(f.type);
    if (!ticket.ok) throw new Error(ticket.error);
    // Direct browser -> R2 upload via the short-lived presigned URL.
    const res = await fetch(ticket.uploadUrl, { method: "PUT", body: f, headers: { "content-type": f.type } });
    if (!res.ok) throw new Error(t("announce.imageUploadFailed"));
    return ticket.publicUrl;
  }

  function submit() {
    setDone(false); setErr(null);
    if (audience === "sections" && chosen.size === 0) { setErr(t("announce.needSection")); return; }
    start(async () => {
      try {
        let imageUrl: string | null = null;
        if (file) { setStage("uploading"); imageUrl = await uploadImage(file); }
        setStage("saving");
        const res = await createAnnouncement({
          title, body, audience,
          sectionIds: audience === "sections" ? [...chosen] : undefined,
          imageUrl,
          choices,
        });
        if (!res.ok) { setErr(res.error ?? t("common.error")); return; }
        setTitle(""); setBody(""); setChoices(emptyChoices); removeFile();
        if (sections.length !== 1) setChosen(new Set());
        setDone(true); router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : t("common.error"));
      } finally {
        setStage("idle");
      }
    });
  }

  const ids = (list: string[]) => list.map(Number);
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Fld label="Title" htmlFor="an-t"><Input required id="an-t" value={title} onChange={(e) => { setDone(false); setTitle(e.target.value); }} placeholder={t("x.announceTitle")} /></Fld>
      <Fld label={t("feedback.message")} htmlFor="an-b"><Textarea required id="an-b" rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></Fld>
      <Fld label={t("announce.sendTo")}>
        {allowSchool ? <Choices label={t("announce.sendTo")} value={audience} onChange={([v]) => setAudience(v as "school" | "sections")} options={[{ value: "school", label: t("announce.scopeSchool") }, { value: "sections", label: sectionsLabel ?? t("announce.chooseSections") }]} /> : sections.length > 1 && <p>{sectionsLabel ?? t("announce.chooseSections")}</p>}
        {audience === "sections" && (sections.length === 1 ? <p className={allowSchool ? "mt-3" : ""}>{sections[0].class_name} {sections[0].name}</p> : (
          <div className="mt-3 rounded-[8px] bg-panel p-4">
            <div className="mb-3 flex items-center gap-2"><b className="mr-auto font-semibold">{t("announce.chosenCount", { n: chosen.size })}</b><Btn size={28} onClick={() => setChosen(new Set(sections.map((s) => s.id)))}>All</Btn><Btn size={28} onClick={() => setChosen(new Set())}>None</Btn></div>
            <ul className="max-h-80 space-y-4 overflow-y-auto">{classes.map((c) => {
              const mine = c.sections.map((s) => s.id), n = mine.filter((id) => chosen.has(id)).length;
              return (
                <li key={c.id}>
                  <Checkbox label={`${t("common.class")} ${c.name}`} help={n > 0 && n < mine.length ? `${n} of ${mine.length} sections` : undefined} checked={n === mine.length} onChange={(e) => toggleClass(mine, e.target.checked)} />
                  {mine.length > 1 && <div className="mt-2 pl-7"><Choices many label={`Sections of ${c.name}`} value={mine.filter((id) => chosen.has(id)).map(String)} onChange={(next) => setChosen((cur) => { const on = new Set([...cur].filter((id) => !mine.includes(id))); for (const id of ids(next)) on.add(id); return on; })} options={c.sections.map((s) => ({ value: String(s.id), label: s.name }))} /></div>}
                </li>
              );
            })}</ul>
          </div>
        ))}
      </Fld>
      <Fld label="Picture">
        <FilePick file={file} label={t("announce.addImage")} accept="image/*" disabled={pending} onPick={(f) => (f ? pickFile(f) : removeFile())} />
        {preview && <img src={preview} alt="" className="mt-3 max-h-48 rounded-[8px] object-contain" />}
      </Fld>
      <NoticeOptions value={choices} onChange={setChoices} colleges={colleges} />
      {err ? <Note ok={false}>{err}</Note> : done && <Note ok>Posted.</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !title || !body}>{pending ? (stage === "uploading" ? t("announce.uploading") : t("common.saving")) : "Post"}</Btn>
    </form>
  );
}
