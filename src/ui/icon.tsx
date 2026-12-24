// The dashboard's interface icons: Hugeicons (free rounded line set, MIT; glyphs and notice in ./icon-data.ts).
// <Icon name="fees" /> takes the names the product already used (console/icons.tsx) as well as the set's own names,
// so a page moves over by changing its import. The Eternity console keeps its own drawn set.
import type { IconName as OldName } from "@/components/console/icons";
import { GLYPHS, type GlyphName } from "./icon-data";

// one icon for one idea
const OLD: Record<OldName, GlyphName> = {
  overview: "chart-bar", institution: "buildings", new: "plus", team: "users-three", students: "graduation-cap", staff: "identification-card",
  guardians: "users", access: "lock", classes: "chalkboard", attendance: "user-check", exams: "exam", fees: "receipt", admissions: "user-check",
  transport: "bus", library: "books", announcements: "bell", settings: "gear", campuses: "buildings", admins: "lock", search: "magnifying-glass",
  print: "printer", download: "download-simple", "chevron-down": "caret-down", "chevron-right": "caret-right", "chevron-left": "caret-left",
  "sign-out": "sign-out", info: "info", external: "arrow-square-out", "arrow-up": "arrow-up", "arrow-down": "arrow-down", home: "house",
  briefcase: "notebook", pulse: "chart-bar", alert: "warning-circle", idcard: "identification-card", calendar: "calendar-dots",
  enquiry: "chat-text", visitor: "user", check: "check", edit: "pencil-simple", phone: "phone", mail: "envelope-simple", person: "user", talk: "chat-text",
};

export type { GlyphName };
export type IconName = OldName | GlyphName;

export const glyphOf = (name: IconName): GlyphName => (name in OLD ? OLD[name as OldName] : (name as GlyphName));

/** An interface icon in the colour of the text around it. Decorative: the button or link it sits in carries the name. */
export function Icon({ name, size = 18, className, weight }: { name: IconName; size?: number; className?: string; weight?: number }) {
  // the line looks equally thick at every size: small icons get a thicker one, large ones a thinner one
  const w = weight ?? (size <= 14 ? 2.15 : size >= 24 ? 1.55 : 1.85);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false" className={className} style={{ flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: GLYPHS[glyphOf(name)] }} />
  );
}
