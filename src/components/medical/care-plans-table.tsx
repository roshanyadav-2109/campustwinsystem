"use client";
import { SmartTable } from "@/ui/smart-table";
import { Face } from "@/ui/parts";
import { EmergencyCardButton } from "@/components/medical/emergency-card";

// The class teacher's care plans as a sheet-like table (owner, 26 Dec 2026): filter by allergy or blood group, sort, move
// columns; each student with their picture.
export type CareRow = {
  id: number; name: string; photo: string | null; gender: string | null;
  plans: { name: string; instruction: string | null }[]; allergies: string | null; blood: string | null;
};

export function CarePlansTable({ rows, tableClass }: { rows: CareRow[]; tableClass?: string }) {
  return (
    <div className="care-plans" data-phone="keep"><SmartTable id="care-plans" rows={rows} rowKey={(r) => r.id} className={tableClass}
      picks={[
        { key: "allergy", label: "Allergy", options: [...new Set(rows.map((r) => r.allergies).filter(Boolean) as string[])].sort().map((a) => ({ key: a, label: a, test: (r: CareRow) => r.allergies === a })) },
        { key: "blood", label: "Blood group", options: [...new Set(rows.map((r) => r.blood).filter(Boolean) as string[])].sort().map((a) => ({ key: a, label: a, test: (r: CareRow) => r.blood === a })) },
      ].filter((p) => p.options.length > 1 && p.options.length <= 6)}
      cols={[
        { key: "name", label: "Student", head: true, text: (r) => r.name, noFilter: true,
          cell: (r) => <span className="flex min-w-0 items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={28} /><span className="min-w-0">{r.name}</span></span> },
        { key: "plan", label: "What to do", text: (r) => r.plans.map((p) => p.name).join(", "),
          cell: (r) => r.plans.map((p, i) => <span key={i} className="block"><b className="font-semibold">{p.name}</b>{p.instruction ? `: ${p.instruction}` : ""}</span>) },
        { key: "allergy", label: "Allergies", text: (r) => r.allergies ?? "", cell: (r) => r.allergies ?? "" },
        { key: "blood", label: "Blood group", text: (r) => r.blood ?? "", cell: (r) => r.blood ?? "", className: "whitespace-nowrap" },
        { key: "card", label: "Emergency card", text: () => "", noFilter: true, cell: (r) => <EmergencyCardButton studentId={r.id} label="Emergency card" /> },
      ]} /></div>
  );
}
