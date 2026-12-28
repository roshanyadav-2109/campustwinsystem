import { portalRpc } from "@/lib/portal";
import { btnGhost, Chip, Section } from "@/components/ui";
import { applyScholarship, withdrawScholarship } from "../../sch-actions";
import { bigBtn, field, Note } from "../../portal-frame";

export type Data = { open: { id: number; name: string; about: string | null; award_kind: string; award_value: number; years: number; renewal: string | null; closes_on: string | null; docs: { label: string }[]; failed: string[] }[];
  mine: { id: number; name: string; status: string; award_kind: string | null; award_value: number | null; years: number | null; renewal: string | null; reason: string | null }[] };
const STATE: Record<string, string> = { applied: "Applied", shortlisted: "Being reviewed", awarded: "Awarded", rejected: "Not awarded", withdrawn: "Withdrawn" };
const award = (k: string | null, v: number | null, y: number | null) => `${k === "percent" ? `${v}% of the fee` : `Rs ${Number(v).toLocaleString("en-IN")}`} a year${y && y > 1 ? ` for ${y} years` : ""}`;

type Props = { code: string; application: number; formId: number; msg?: string };

// The applicant's scholarships (1057): open schemes (with any rule they do not meet), apply with a statement, status and awards.
export async function Scholarships({ token, ...p }: Props & { token: string }) {
  const { data } = await portalRpc<Data>("portal_scholarships", { p_code: p.code, p_token: token, p_app: p.application });
  return data ? <ScholarshipsView {...p} data={data} /> : null;
}

export function ScholarshipsView({ code, application, formId, msg, data }: Props & { data: Data }) {
  if (!data.open.length && !data.mine.length) return null;
  const hidden = <><input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /></>;
  return (
    <Section title="Scholarships" className="mt-4">
      {msg && <div className="mb-3"><Note>{msg}</Note></div>}
      <div className="divide-y divide-cx-line">
        {data.mine.map((m) => (
          <div key={m.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 space-y-1"><p className="text-[14.5px] font-medium">{m.name}</p>
              <Chip tone={m.status === "awarded" ? "ok" : m.status === "rejected" ? "bad" : m.status === "withdrawn" ? "off" : "info"}>{STATE[m.status] ?? m.status}</Chip>
              {m.status === "awarded" && <p className="text-[13.5px]">{award(m.award_kind, m.award_value, m.years)}</p>}
              {m.status === "awarded" && m.renewal && <p className="text-[13px] text-cx-muted">To keep it: {m.renewal}</p>}
              {m.reason && <p className="text-[13px] text-cx-muted">{m.reason}</p>}</div>
            {["applied", "shortlisted"].includes(m.status) && <form action={withdrawScholarship}>{hidden}<input type="hidden" name="id" value={m.id} /><button className={btnGhost}>Withdraw</button></form>}
          </div>
        ))}
        {data.open.map((s) => (
          <form key={s.id} action={applyScholarship} className="space-y-2 py-4 first:pt-0 last:pb-0">
            {hidden}<input type="hidden" name="scholarship" value={s.id} />
            <p className="text-[15px] font-semibold">{s.name}</p>
            <p className="text-[14px] font-medium text-[#0f7f50]">{award(s.award_kind, s.award_value, s.years)}</p>
            {s.about && <p className="text-[13.5px] text-cx-text-2">{s.about}</p>}
            {s.renewal && <p className="text-[13px] text-cx-muted">To keep it each year: {s.renewal}</p>}
            {s.docs.length > 0 && <p className="text-[13px] text-cx-muted">Documents: {s.docs.map((d) => d.label).join(", ")}</p>}
            {s.failed.length ? <p className="rounded-lg bg-[#fff1f3] px-4 py-3 text-[13.5px] text-cx-bad">You do not meet: {s.failed.join("; ")}</p> : (
              <>
                <textarea name="statement" rows={2} maxLength={2000} placeholder="Why should you get it? (optional)" aria-label="Statement" className={field} />
                <button className={bigBtn}>Apply</button>
              </>
            )}
          </form>
        ))}
      </div>
    </Section>
  );
}
