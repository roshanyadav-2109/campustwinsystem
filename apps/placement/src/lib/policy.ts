// Placement policy rules (package D). The database (plc._d_rules_ok, plc._d_eval) is the authority; this file only describes the
// fields for the form and turns a submitted form into the rules object. There is no gender or personal-attribute rule.

export type Rules = {
  max_offers?: number | null;
  offer_counts_when?: "issued" | "accepted" | null;
  dream_min_ctc?: number | null;
  super_dream_min_ctc?: number | null;
  dream_attempts?: number | null;
  upgrade_requires_higher_tier?: boolean | null;
  hike_multiple?: number | null;
  hike_min_gap?: number | null;
  super_dream_final?: boolean | null;
  ppo_counts_as_offer?: boolean | null;
  ppo_max?: number | null;
  internship_counts_as_offer?: boolean | null;
  max_internships?: number | null;
  block_after_reneging?: boolean | null;
  opt_out_allowed?: boolean | null;
  opt_out_deadline?: string | null;
  opt_out_excluded_from_denominator?: boolean | null;
  reneging_note?: string | null;
  note?: string | null;
};

export const DEFAULTS: Required<Rules> = {
  max_offers: 1, offer_counts_when: "accepted", dream_min_ctc: null, super_dream_min_ctc: null, dream_attempts: 1,
  upgrade_requires_higher_tier: true, hike_multiple: null, hike_min_gap: null, super_dream_final: true, ppo_counts_as_offer: true,
  ppo_max: 1, internship_counts_as_offer: false, max_internships: null, block_after_reneging: false, opt_out_allowed: true,
  opt_out_deadline: null, opt_out_excluded_from_denominator: true, reneging_note: null, note: null,
};

type Field =
  | { key: keyof Rules; kind: "int" | "money" | "multiple"; label: string; help?: string }
  | { key: keyof Rules; kind: "bool"; label: string; help?: string }
  | { key: keyof Rules; kind: "date" | "text"; label: string; help?: string }
  | { key: keyof Rules; kind: "choice"; label: string; help?: string; options: [string, string][] };

// Grouped for the form.
export const FIELD_GROUPS: { title: string; desc: string; fields: Field[] }[] = [
  { title: "Offers per student", desc: "How many job offers a student may hold, and when an offer starts to count.", fields: [
    { key: "max_offers", kind: "int", label: "Offers a student may hold", help: "Usually 1 (one student, one offer)." },
    { key: "offer_counts_when", kind: "choice", label: "An offer counts once it is", options: [["accepted", "accepted by the student"], ["issued", "issued by the company"]] },
  ] },
  { title: "Dream and super dream tiers", desc: "Tiers come from the annual CTC. Leave a threshold empty to switch that tier off.", fields: [
    { key: "dream_min_ctc", kind: "money", label: "Dream from (annual CTC, Rs)" },
    { key: "super_dream_min_ctc", kind: "money", label: "Super dream from (annual CTC, Rs)" },
    { key: "super_dream_final", kind: "bool", label: "A super dream offer is final", help: "The student is out of further placements." },
  ] },
  { title: "Upgrades for placed students", desc: "A placed student may sit for a better offer only within these limits.", fields: [
    { key: "dream_attempts", kind: "int", label: "Upgrade attempts allowed", help: "0 = no second chance at all." },
    { key: "upgrade_requires_higher_tier", kind: "bool", label: "The new offer must be in a higher tier" },
    { key: "hike_multiple", kind: "multiple", label: "New CTC at least this many times the current one", help: "For example 1.5. Empty = no multiple rule." },
    { key: "hike_min_gap", kind: "money", label: "New CTC at least this much more (Rs)", help: "For example 150000. Empty = no gap rule." },
  ] },
  { title: "Pre-placement offers and internships", desc: "", fields: [
    { key: "ppo_counts_as_offer", kind: "bool", label: "A pre-placement offer counts as an offer" },
    { key: "ppo_max", kind: "int", label: "Pre-placement offers per student per session" },
    { key: "internship_counts_as_offer", kind: "bool", label: "An internship counts as an offer" },
    { key: "max_internships", kind: "int", label: "Internships a student may take", help: "Empty = no limit." },
  ] },
  { title: "Opting out and reneging", desc: "", fields: [
    { key: "opt_out_allowed", kind: "bool", label: "Students may ask to opt out of placements" },
    { key: "opt_out_deadline", kind: "date", label: "Last date to ask to opt out" },
    { key: "opt_out_excluded_from_denominator", kind: "bool", label: "Opted-out students are left out of the placement % (the active policy decides; the report setting applies only when no policy sets it)" },
    { key: "block_after_reneging", kind: "bool", label: "A student who accepted and did not join may not apply again" },
    { key: "reneging_note", kind: "text", label: "Note on reneging shown to students" },
    { key: "note", kind: "text", label: "Other notes shown to students" },
  ] },
];

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(/,/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

// The form posts every field; empty numbers become null (no rule), checkboxes become true/false.
export function rulesFromForm(f: FormData): { rules?: Rules; error?: string } {
  const r: Rules = {};
  for (const g of FIELD_GROUPS) for (const fld of g.fields) {
    const raw = f.get(fld.key);
    if (fld.kind === "bool") { (r as Record<string, unknown>)[fld.key] = raw === "on"; continue; }
    if (fld.kind === "int" || fld.kind === "money" || fld.kind === "multiple") {
      const n = num(raw);
      if (Number.isNaN(n)) return { error: `${fld.label}: enter a number.` };
      if (n !== null && fld.kind === "int" && (!Number.isInteger(n) || n < 0 || n > 20)) return { error: `${fld.label}: a whole number from 0 to 20.` };
      if (n !== null && fld.kind === "multiple" && (n < 1 || n > 10)) return { error: `${fld.label}: between 1 and 10.` };
      if (n !== null && n < 0) return { error: `${fld.label}: cannot be negative.` };
      (r as Record<string, unknown>)[fld.key] = n;
      continue;
    }
    if (fld.kind === "date") {
      const s = String(raw ?? "").trim();
      if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: `${fld.label}: pick a date.` };
      (r as Record<string, unknown>)[fld.key] = s || null;
      continue;
    }
    const s = String(raw ?? "").trim();
    if (fld.kind === "text" && s.length > 500) return { error: `${fld.label}: at most 500 characters.` };
    (r as Record<string, unknown>)[fld.key] = s || null;
  }
  if (r.max_offers == null) r.max_offers = 1;
  if (r.dream_min_ctc != null && r.super_dream_min_ctc != null && r.super_dream_min_ctc < r.dream_min_ctc) return { error: "Super dream cannot start below dream." };
  // nulls are dropped so the database applies its defaults
  return { rules: Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)) as Rules };
}

export const full = (r: Rules | null | undefined): Required<Rules> => ({ ...DEFAULTS, ...Object.fromEntries(Object.entries(r ?? {}).filter(([, v]) => v !== null)) });

const lpa = (n: number) => (n >= 100000 ? `${(n / 100000).toFixed(2).replace(/\.?0+$/, "")} LPA` : `Rs ${n.toLocaleString("en-IN")}`);

// Plain-language summary for students and the policy list.
export function summary(rules: Rules | null | undefined): string[] {
  const r = full(rules);
  const out: string[] = [];
  out.push(`Each student may hold ${r.max_offers} offer${r.max_offers === 1 ? "" : "s"}; an offer counts once it is ${r.offer_counts_when}.`);
  if (r.dream_min_ctc != null) out.push(`Dream offers: ${lpa(r.dream_min_ctc)} and above.`);
  if (r.super_dream_min_ctc != null) out.push(`Super dream offers: ${lpa(r.super_dream_min_ctc)} and above${r.super_dream_final ? " (final: no further placements)" : ""}.`);
  if ((r.dream_attempts ?? 0) > 0) {
    const parts = [r.upgrade_requires_higher_tier ? "in a higher tier" : null, r.hike_multiple != null ? `at least ${r.hike_multiple} times the current CTC` : null,
      r.hike_min_gap != null ? `at least ${lpa(r.hike_min_gap)} more` : null].filter(Boolean);
    out.push(`A placed student gets ${r.dream_attempts} upgrade attempt${r.dream_attempts === 1 ? "" : "s"}${parts.length ? `, only for an offer ${parts.join(" and ")}` : ""}.`);
  } else out.push("No upgrades once placed.");
  out.push(r.ppo_counts_as_offer ? `A pre-placement offer counts as an offer (at most ${r.ppo_max ?? "any number"} per session).` : "Pre-placement offers do not count towards the limit.");
  out.push(r.internship_counts_as_offer ? "Internships count as offers." : `Internships do not count as offers${r.max_internships != null ? ` (at most ${r.max_internships})` : ""}.`);
  out.push(r.opt_out_allowed ? `Students may ask to opt out${r.opt_out_deadline ? ` until ${r.opt_out_deadline}` : ""}.` : "Opting out is not allowed.");
  if (r.block_after_reneging) out.push("A student who accepts an offer and does not join may not apply again.");
  if (r.reneging_note) out.push(r.reneging_note);
  if (r.note) out.push(r.note);
  return out;
}

export const TIER_LABEL: Record<string, string> = { regular: "Regular", dream: "Dream", super_dream: "Super dream" };
export const PATH_LABEL: Record<string, string> = { first: "First offer", upgrade: "Upgrade", exception: "By exception", internship: "Internship", blocked: "Blocked" };
