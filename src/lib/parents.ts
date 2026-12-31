// Father, mother and guardian are always shown on their own, never as one "Parent" (owner, 27 and 31 Dec 2026).
type Person = { fullName: string; relation: string | null };
type Has<T extends Person> = { guardian?: T | null; guardians?: T[] } | null | undefined;

const kindOf = (relation: string | null) => {
  const r = (relation ?? "").trim().toLowerCase();
  if (/^(father|papa|dad)/.test(r)) return "father" as const;
  if (/^(mother|mummy|mum|mom)/.test(r)) return "mother" as const;
  return "guardian" as const;
};

export function parentsOf<T extends Person>(s: Has<T>): { father?: T; mother?: T; guardian?: T } {
  const all = s?.guardians?.length ? s.guardians : s?.guardian ? [s.guardian] : [];
  const out: { father?: T; mother?: T; guardian?: T } = {};
  for (const p of all) out[kindOf(p.relation)] ??= p;
  return out;
}
