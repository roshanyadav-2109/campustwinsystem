import { guardTab } from "@/lib/access";
import { hw } from "@/lib/words";
import { getSession } from "@/lib/session";
import { financeUrl, staffIn } from "@/lib/product-redirect";
import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { getReference } from "@/lib/data/reference";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SPECS, type Kind } from "./specs";
import { ImportWizard } from "./import-wizard";
import type { SectionRef } from "@/app/dashboard/students/manage/rules";
import { canSetUp } from "@/lib/roles";

type Run = { id: number; kind: string; source: string | null; file_name: string | null; total: number; added: number; updated: number; failed: number; created_at: string };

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
  };
  const kinds = SPECS.filter((k) => may[k.kind] && (!k.edition || (k.edition === "higher") === he)).map((k) => k.kind);

  let sections: SectionRef[] = [];
  if (kinds.includes("students")) {
    const ref = await getReference();
    sections = ref.sections.map((x) => ({ id: x.id, label: `${x.class?.name ?? ""}-${x.name}`, className: x.class?.name ?? "", sectionName: x.name, classLevel: x.class?.level ?? 0 }));
  }
  const supabase = await createClient();
  const { data: runs } = await supabase.from("ct_import_run" as never).select("id, kind, source, file_name, total, added, updated, failed, created_at").order("id", { ascending: false }).limit(15);
  const titleOf = new Map(SPECS.map((k) => [k.kind as string, k.title]));

  return (
    <div className="space-y-5">
      <PageHeader title="Data import" description={await hw("Bring data from Excel or CSV. Problems are shown before anything is saved. Running a file again makes no duplicates.")} />
      {/* investor demo only: the first class-section, for Twin Agent's sample admissions sheet */}
      {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && sections.length > 0 && (() => {
        const first = [...sections].sort((a, b) => a.classLevel - b.classLevel || a.sectionName.localeCompare(b.sectionName))[0];
        return <span hidden data-twin-section={`${first.className}-${first.sectionName}`} />;
      })()}
      {kinds.length ? <ImportWizard kinds={kinds} sections={sections} /> : <p className="text-[14px] text-ink-500">There is nothing here you can import with your role.</p>}
      {staffIn(s, "finance", "fees") && (
        <p className="text-[14px] text-ink-700">
          Fee opening balances are brought in through <Link href={financeUrl("/fees/opening", s.financeOrg)} className="font-medium text-[#2a5ee0] underline">Eternity Finance</Link>.
        </p>
      )}
      <Card>
        <CardHeader title="Recent imports" />
        <CardBody>
          {(runs as unknown as Run[] | null)?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead><tr className="text-left text-ink-700"><th className="py-2 font-semibold">When</th><th className="py-2 font-semibold">What</th><th className="py-2 font-semibold">File</th><th className="py-2 font-semibold">Rows</th><th className="py-2 font-semibold">Added</th><th className="py-2 font-semibold">Updated</th><th className="py-2 font-semibold">Skipped</th></tr></thead>
                <tbody>
                  {(runs as unknown as Run[]).map((r) => (
                    <tr key={r.id} className="border-t border-hair">
                      <td className="py-1.5 tabular text-ink-700">{new Date(r.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</td>
                      <td className="py-1.5 text-ink-900">{titleOf.get(r.kind) ?? r.kind}{r.source && r.source !== "generic" ? ` (${r.source})` : ""}</td>
                      <td className="max-w-[220px] truncate py-1.5 text-ink-700">{r.file_name ?? ""}</td>
                      <td className="py-1.5 tabular">{r.total}</td><td className="py-1.5 tabular">{r.added}</td><td className="py-1.5 tabular">{r.updated}</td>
                      <td className={`py-1.5 tabular ${r.failed ? "text-down" : ""}`}>{r.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-[13px] text-ink-500">No imports yet.</p>}
        </CardBody>
      </Card>
    </div>
  );
}
