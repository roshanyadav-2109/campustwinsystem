// One line for a TDS section in a dropdown. Several sections share a long name that differs only at the end (194A for a senior
// citizen and for anyone else), so a long name is shortened in the middle, never at the end.
type S = { section_code: string; name: string; old_section: string | null; new_section?: string | null; rate: number | string };
export function sectionLabel(s: S): string {
  const n = s.name.length > 90 ? `${s.name.slice(0, 48)}… ${s.name.slice(-38)}` : s.name;
  return `${s.old_section ? `${s.old_section} · ` : ""}${n} (${s.rate}%)`;
}
