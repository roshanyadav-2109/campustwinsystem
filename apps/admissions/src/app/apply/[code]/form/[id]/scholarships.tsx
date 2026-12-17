import { portalRpc } from "@/lib/portal";
import { btnGhost, btnPrimary, inputCls } from "@/components/ui";
import { applyScholarship, withdrawScholarship } from "../../sch-actions";

const card = "rounded-[10px] border border-cx-line bg-cx-card";
type Data = { open: { id: number; name: string; about: string | null; award_kind: string; award_value: number; years: number; renewal: string | null; closes_on: string | null; docs: { label: string }[]; failed: string[] }[];
  mine: { id: number; name: string; status: string; award_kind: string | null; award_value: number | null; years: number | null; renewal: string | null; reason: string | null }[] };
const STATE: Record<string, string> = { applied: "Applied", shortlisted: "Being reviewed", awarded: "Awarded", rejected: "Not awarded", withdrawn: "Withdrawn" };
const award = (k: string | null, v: number | null, y: number | null) => `${k === "percent" ? `${v}% of the fee` : `Rs ${Number(v).toLocaleString("en-IN")}`} a year${y && y > 1 ? ` for ${y} years` : ""}`;

// The applicant's scholarships (1057): open schemes (with any rule they do not meet), apply with a statement, status and awards.
export async function Scholarships({ code, token, application, formId, msg }: { code: string; token: string; application: number; formId: number; msg?: string }) {
  const { data } = await portalRpc<Data>("portal_scholarships", { p_code: code, p_token: token, p_app: application });
  if (!data || (!data.open.length && !data.mine.length)) return null;
  const hidden = <><input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /></>;
  return (
    <section className="mt-8">
      <h2 className="text-[16px] font-semibold text-cx-text">Scholarships</h2>
      {msg && <p role="status" className="mt-2 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">{msg}</p>}
      {data.mine.length > 0 && (
        <div className={`${card} mt-3 divide-y divide-cx-line`}>
          {data.mine.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div><p className="text-[14px] font-medium text-cx-text">{m.name}</p>
                <p className="text-[13px] text-cx-muted">{STATE[m.status] ?? m.status}{m.status === "awarded" ? `: ${award(m.award_kind, m.award_value, m.years)}${m.renewal ? `. To keep it: ${m.renewal}` : ""}` : ""}{m.reason ? ` (${m.reason})` : ""}</p></div>
              {["applied", "shortlisted"].includes(m.status) && <form action={withdrawScholarship}>{hidden}<input type="hidden" name="id" value={m.id} /><button className={btnGhost}>Withdraw</button></form>}
            </div>
          ))}
        </div>
      )}
      {data.open.map((s) => (
        <form key={s.id} action={applyScholarship} className={`${card} mt-3 space-y-2 p-5`}>
          {hidden}<input type="hidden" name="scholarship" value={s.id} />
          <p className="text-[14px] font-medium text-cx-text">{s.name} <span className="font-normal text-cx-muted">· {award(s.award_kind, s.award_value, s.years)}</span></p>
          {s.about && <p className="text-[13px] text-cx-text-2">{s.about}</p>}
          {s.renewal && <p className="text-[12.5px] text-cx-muted">To keep it each year: {s.renewal}</p>}
          {s.docs.length > 0 && <p className="text-[12.5px] text-cx-muted">Documents: {s.docs.map((d) => d.label).join(", ")}</p>}
          {s.failed.length ? <p className="text-[13px] text-cx-bad">You do not meet: {s.failed.join("; ")}</p> : (
            <>
              <textarea name="statement" rows={2} maxLength={2000} placeholder="Why should you get it? (optional)" aria-label="Statement" className={inputCls} />
              <button className={btnPrimary}>Apply</button>
            </>
          )}
        </form>
      ))}
    </section>
  );
}
