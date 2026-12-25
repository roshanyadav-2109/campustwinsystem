// Gender as CampusTwin asks for it (owner, 25 Dec 2026): required for students and staff, in plain words.
// Shared by the forms, the bulk uploads, their server actions and the default pictures.
export type Gender = "male" | "female" | "other" | "undisclosed";

export const GENDER_OPTIONS: [Gender, string][] = [["female", "Female"], ["male", "Male"], ["other", "Other"], ["undisclosed", "Prefer not to say"]];
export const GENDER_WORDS = "Male, Female, Other or Prefer not to say";

export const isGender = (g: unknown): g is Gender => GENDER_OPTIONS.some(([v]) => v === g);
export const genderLabel = (g: string | null | undefined) => GENDER_OPTIONS.find(([v]) => v === g)?.[1] ?? "";

/** What people type in a sheet, any case: "M", "female", "Prefer not to say". null when blank, "bad" when not understood. */
export function parseGender(raw: string): Gender | null | "bad" {
  const s = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return raw.trim() ? "bad" : null;
  if (["m", "male", "boy", "b"].includes(s)) return "male";
  if (["f", "female", "girl", "g"].includes(s)) return "female";
  if (["o", "other", "others"].includes(s)) return "other";
  if (["prefernottosay", "notsay", "undisclosed"].includes(s)) return "undisclosed";
  return "bad";
}

/** A parent's picture follows their relation; anyone else stays neutral. */
export const relationGender = (relation: string | null | undefined): Gender | null => {
  const r = (relation ?? "").trim().toLowerCase();
  return r === "father" ? "male" : r === "mother" ? "female" : null;
};
