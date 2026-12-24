"use client";
// The icon of a file's real type, from one complete family per institution: Google's own file icons, Microsoft's own, or our
// coloured ones. The files are unaltered copies in public/icons/files; sources and terms: public/icons/files/SOURCES.md.
// The family comes from <FileFamilyProvider>, set once in the dashboard layout (src/ui/file-family.ts); without it: ours.
import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";

export type FileFamily = "google" | "microsoft" | "plain";
const Family = createContext<FileFamily>("plain");
export function FileFamilyProvider({ family, children }: { family: FileFamily; children: React.ReactNode }) {
  return <Family.Provider value={family}>{children}</Family.Provider>;
}

type Art = "pdf" | "xlsx" | "csv" | "docx" | "pptx" | "video" | "audio" | "zip" | "photo" | "txt" | "genericfile";
const TYPES: Record<Art, [string, RegExp, RegExp]> = {
  // [what a screen reader says, file endings, content types and the product's own kind words]
  pdf: ["PDF", /\.pdf$/i, /^pdf$|\/pdf/i],
  xlsx: ["Excel", /\.(xlsx?|xlsm|ods)$/i, /^excel$|spreadsheet|ms-excel/i],
  csv: ["CSV", /\.csv$/i, /csv/i],
  docx: ["Word", /\.(docx?|odt|rtf)$/i, /^word$|wordprocessing|msword|opendocument\.text|rtf/i],
  pptx: ["PowerPoint", /\.(pptx?|odp)$/i, /^powerpoint$|presentation|ms-powerpoint/i],
  video: ["Video", /\.(mp4|mov|webm|mkv|avi|m4v)$/i, /^video/i],
  audio: ["Sound", /\.(mp3|m4a|wav|ogg|aac)$/i, /^audio/i],
  zip: ["ZIP", /\.(zip|rar|7z)$/i, /zip|7z|rar|^archive$/i],
  photo: ["Picture", /\.(jpe?g|png|webp|gif|heic|svg|bmp)$/i, /^image/i],
  txt: ["Text", /\.(txt|md)$/i, /^text/i],
  genericfile: ["File", /$^/, /$^/],
};
const GOOGLE_DOC: Record<string, [string, string]> = {
  document: ["docs", "Google Docs"], spreadsheets: ["sheets", "Google Sheets"], presentation: ["slides", "Google Slides"], forms: ["forms", "Google Forms"],
};

/** name: the file's name or its link. kind: its content type or kind word ("pdf", "word", "image/png") when the name does not say. */
export function FileIcon({ name = "", kind, big = false, className }: { name?: string; kind?: string | null; big?: boolean; className?: string }) {
  const family = useContext(Family);
  const px = big ? 32 : 24;
  const link = /^(?:https?:\/\/)?(docs|drive)\.google\.com(?:\/a\/[^/]+)?\/(\w+)?/i.exec(name);
  const doc = link ? GOOGLE_DOC[(link[2] ?? "").toLowerCase()] : undefined;
  let src: string, alt: string;
  if (doc) { src = `google/${doc[0]}.png`; alt = doc[1]; }
  else if (link) { src = "google-drive.png"; alt = "File in Google Drive"; }
  else {
    const all = Object.keys(TYPES) as Art[];
    const art = all.find((k) => TYPES[k][1].test(name)) ?? (kind ? all.find((k) => TYPES[k][2].test(kind)) : undefined) ?? "genericfile";
    alt = TYPES[art][0];
    src = family === "google" ? `google/${art}.png` : family === "microsoft" ? `microsoft/${px}/${art}.svg` : `plain/${art}.svg`;
  }
  // eslint-disable-next-line @next/next/no-img-element -- a small static icon, sized here
  return <img src={`/icons/files/${src}`} alt={alt} width={px} height={px} loading="lazy" decoding="async" className={cn("shrink-0 object-contain", className)} style={{ width: px, height: px }} />;
}

/** The icon with the file's name beside it; a long name is cut with dots. */
export function FileName({ name, label, kind, big }: { name: string; label?: string; kind?: string | null; big?: boolean }) {
  return <span className="kc-file"><FileIcon name={name} kind={kind} big={big} /><span title={label ?? name}>{label ?? name}</span></span>;
}
