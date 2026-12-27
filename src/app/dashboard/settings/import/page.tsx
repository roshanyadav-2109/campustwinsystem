import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { financeUrl, staffIn } from "@/lib/product-redirect";
import { createClient } from "@/lib/supabase/server";
import { getReference } from "@/lib/data/reference";
import { SPECS, type Kind } from "./specs";
import { ImportPage, type Remembered, type RunRow } from "./import-wizard";
import type { SectionRef } from "@/app/dashboard/students/manage/rules";
import { canSetUp } from "@/lib/roles";

type Run = { id: number; kind: string; source: string | null; file_name: string | null; total: number; added: number; updated: number; failed: number; same: number; created_at: string; matching: { matched?: number; extra?: number; out?: number } | null };

// Settings, Data import: move an institution's data in from Excel, CSV or another system's export. Each kind is offered only
// to the people the database lets write it (the same people as on the regular screens).
export default async function DataImportPage() {
  const denied = await guardTab("/dashboard/settings/import");
  if (denied) return denied;
  const s = (await getSession())!;
  const office = s.staffRole === "office";
  // the institution's set-up (records, programmes, courses): the office, the main admin or the IT coordinator (1005)
  const erp = canSetUp(s);
  const has = (t: string) => s.accessTypes.includes(t);
  const mod = (m: string) => s.school.modules?.[m] !== false;
  const he = s.school.higherEd;
  const may: Record<Kind, boolean> = {
    students: office || erp,
    staff: office || erp,
    classes: !he && (office || erp || s.staffRole === "principal"),
    subjects: !he && (office || erp || s.staffRole === "principal"),
    programmes: he && (office || erp),
    courses: he && (office || erp),
    // a school whose fees are kept in Eternity Finance (0867): fee heads and opening dues are brought in there
    fee_heads: mod("fees") && (office || has("finance_head")) && !staffIn(s, "finance", "fee_setup"),
    opening_balances: mod("fees") && (office || has("finance_head")) && !staffIn(s, "finance", "fees"),
    marks: !he && office,
    results: he && (office || erp || s.isHead || has("exams_head") || has("exams_deputy")),
    library: mod("library") && (office || has("librarian")) && !!s.staffId,
    hostel_rooms: mod("hostel") && office,
    hostel_allocations: mod("hostel") && office,
    routes: mod("transport") && (office || has("transport_head")),
    riders: mod("transport") && (office || has("transport_head")),
    left_students: office || erp,
    past_classes: office || erp,
    student_other: office || erp,
  };
  const kinds = SPECS.filter((k) => may[k.kind] && (!k.edition || (k.edition === "higher") === he)).map((k) => k.kind);

  let sections: SectionRef[] = [];
  if (kinds.includes("students")) {
    const ref = await getReference();
    sections = ref.sections.map((x) => ({ id: x.id, label: `${x.class?.name ?? ""}-${x.name}`, className: x.class?.name ?? "", sectionName: x.name, classLevel: x.class?.level ?? 0 }));
  }
  const supabase = await createClient();
  const photoWork = kinds.includes("students") && !!s.isAdminScope;
  const [{ data: runs }, { data: summary }, { data: maps }, photos] = await Promise.all([
    supabase.from("ct_import_run" as never).select("id, kind, source, file_name, total, added, updated, failed, same, matching, created_at").order("id", { ascending: false }).limit(15),
    supabase.rpc("ct_import_summary" as never),
    supabase.from("ct_import_map" as never).select("kind, source, heading, target").limit(5000),
    photoWork ? supabase.from("student").select("id", { count: "exact", head: true }).not("photo_path", "is", null) : Promise.resolve({ count: null }),
  ]);
  const remembered: Remembered = {};
  for (const m of (maps ?? []) as unknown as { kind: string; source: string; heading: string; target: string }[]) (remembered[`${m.kind}|${m.source}`] ??= {})[m.heading] = m.target;
  const titleOf = new Map(SPECS.map((k) => [k.kind as string, k.title]));

  const rows: RunRow[] = ((runs ?? []) as unknown as Run[]).map((r) => ({
    id: r.id, what: `${titleOf.get(r.kind) ?? r.kind}${r.source && r.source !== "generic" ? `, ${r.source}` : ""}`, file: r.file_name ?? "", total: r.total, added: r.added, updated: r.updated, failed: r.failed,
    same: r.same, columns: r.matching && typeof r.matching.matched === "number" ? [r.matching.matched, r.matching.extra ?? 0, r.matching.out ?? 0] : null,
    when: new Date(r.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }),
  }));
  // investor demo only: the first class-section, for Twin Agent's sample admissions sheet
  const first = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? [...sections].sort((a, b) => a.classLevel - b.classLevel || a.sectionName.localeCompare(b.sectionName))[0] : undefined;
  return (
    <ImportPage kinds={kinds} sections={sections} runs={rows} brought={(summary ?? {}) as unknown as Record<string, number>} photos={photoWork ? photos.count ?? 0 : null} remembered={remembered} finance={staffIn(s, "finance", "fees") ? financeUrl("/fees/opening", s.financeOrg) : null}>
      {first && <span hidden data-twin-section={`${first.className}-${first.sectionName}`} />}
    </ImportPage>
  );
}
