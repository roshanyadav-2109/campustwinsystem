// The class teacher's children who need care, on a computer: face, name, what to keep away from, blood group. A plan's
// instruction stands under the name; the whole block opens the emergency card. Phones keep the table (care-plans-table.tsx).
import { Face } from "@/ui/parts";
import { Icon } from "@/ui/icon";
import { EmergencyCardButton } from "./emergency-card";
import type { CareRow } from "./care-plans-table";
import "@/ui/blocks.css";

export function CareBlocks({ rows }: { rows: CareRow[] }) {
  return (
    <ul className="ct-care">{rows.map((r) => (
      <li key={r.id}>
        <Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={44} />
        <div className="min-w-0">
          <b title={r.name}>{r.name}</b>
          <p>{r.allergies && <><Icon name="warning-circle" size={16} />{r.allergies}</>}{r.blood && <em>{r.blood}</em>}</p>
          {r.plans.map((p, i) => <p key={i}><Icon name="first-aid" size={16} /><span className="min-w-0 flex-1"><strong className="font-semibold">{p.name}</strong>{p.instruction ? `: ${p.instruction}` : ""}</span></p>)}
        </div>
        <EmergencyCardButton studentId={r.id} label={`Emergency card, ${r.name}`} />
      </li>
    ))}</ul>
  );
}
