import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { lpa } from "@/lib/offer";
import { PATH_LABEL, TIER_LABEL, type Rules } from "@/lib/policy";
import { Section, Empty, Table, td, Kpi, kpiStrip, Status, inputCls, labelCls, btnPrimary } from "@/components/ui";

export const metadata = { title: "Test the placement policy" };
export const dynamic = "force-dynamic";

type Pol = { id: number; name: string; status: string; academic_year: number; rules: Rules };
type Sim = { tier: string; students: number; allowed: number; blocked: number; with_offer: number; upgrades: number;
  by_reason: { reason: string; n: number }[];
  rows: { student_id: number; name: string; roll_number: string; programme: string | null; status: string; held: number; best_ctc: number | null; allowed: boolean; reason: string; path: string }[] };
const KINDS: [string, string][] = [["offer", "Job offer"], ["ppo", "Pre-placement offer"], ["internship", "Internship"]];
const amount = (s?: string) => { const n = Number((s ?? "").replace(/[,\s]/g, "")); return s && Number.isFinite(n) && n >= 0 ? n : null; };

// Two tools: (1) one student against the ACTIVE policy (what they would see), (2) any version, including a draft, against every
// student in your scope for one CTC. Read-only: nothing is saved.
export default async function Simulate({ searchParams }: { searchParams: Promise<{ p?: string; ctc?: string; kind?: string; roll?: string; sctc?: string; skind?: string }> }) {
  const sp = await searchParams;
  const { db, org } = await requireStaff();
  const l = loose(db);
  const { data } = await l.from("policy").select("id, name, status, academic_year, rules").eq("org_id", org.id).neq("status", "archived").order("id", { ascending: false }).limit(50);
  const pols = (data ?? []) as Pol[];
  const kind = KINDS.some(([k]) => k === sp.kind) ? sp.kind! : "offer";
  const ctc = amount(sp.ctc);
  const chosen = pols.find((p) => String(p.id) === sp.p) ?? pols.find((p) => p.status === "draft") ?? pols.find((p) => p.status === "active");

  let sim: Sim | null = null, simErr = "";
  if (sp.ctc !== undefined) {
    if (ctc === null && kind !== "internship") simErr = "Enter the annual CTC to test.";
    else {
      const { data: s, error } = await l.rpc("policy_simulate", { p_org: org.id, p_rules: chosen?.rules ?? {}, p_ctc: ctc, p_kind: kind, p_limit: 200 });
      if (error) simErr = friendly(error.message); else sim = s as Sim;
    }
  }

  let one: { allowed: boolean; reason: string; tier: string; path: string } | null = null, oneErr = "", oneName = "";
  const skind = KINDS.some(([k]) => k === sp.skind) ? sp.skind! : "offer";
  if (sp.roll) {
    const roll = sp.roll.trim().slice(0, 40);
    const { data: st } = await l.from("student").select("id, full_name").eq("org_id", org.id).ilike("roll_number", roll.replace(/[%_\\]/g, "\\$&")).limit(2);
    const rows = (st ?? []) as { id: number; full_name: string }[];
    if (rows.length !== 1) oneErr = "No student with that roll number in your scope.";
    else {
      oneName = rows[0].full_name;
      const { data: c, error } = await l.rpc("policy_check", { p_student: rows[0].id, p_ctc: amount(sp.sctc), p_kind: skind });
      if (error) oneErr = friendly(error.message); else one = (c ?? [])[0] ?? null;
    }
  }

  return (
    <div className="space-y-4">
      <Section title="One student" desc="What the active policy says for this student and this opportunity: the same answer the student sees.">
        <form className="grid gap-3 md:grid-cols-4">
          <div><label className={labelCls} htmlFor="roll">Roll number</label><input id="roll" name="roll" defaultValue={sp.roll} maxLength={40} required className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="sctc">Annual CTC (Rs)</label><input id="sctc" name="sctc" inputMode="numeric" defaultValue={sp.sctc} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="skind">Kind</label><select id="skind" name="skind" defaultValue={skind} className={inputCls}>{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="flex items-end"><button className={btnPrimary}>Check</button></div>
        </form>
        {oneErr && <p role="alert" className="mt-3 text-[13px] text-cx-bad">{oneErr}</p>}
        {one && (
          <p className="mt-3 text-[14px] text-cx-text">
            <b>{oneName}</b>: <Status tone={one.allowed ? "ok" : "bad"}>{one.allowed ? "Allowed" : "Not allowed"}</Status> {one.reason}
            <span className="ml-2 text-[12.5px] text-cx-muted">({TIER_LABEL[one.tier] ?? one.tier}, {PATH_LABEL[one.path] ?? one.path})</span>
          </p>
        )}
      </Section>

      <Section title="Whole batch" desc="Run a version (a draft too) against every student in your scope for one opportunity. Shows who would be blocked and why.">
        <form className="grid gap-3 md:grid-cols-4">
          <div className="md:col-span-2"><label className={labelCls} htmlFor="p">Policy version</label>
            <select id="p" name="p" defaultValue={chosen?.id} className={inputCls}>
              {pols.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.status})</option>)}
              {!pols.length && <option value="">Defaults (no policy yet)</option>}
            </select></div>
          <div><label className={labelCls} htmlFor="ctc">Annual CTC (Rs)</label><input id="ctc" name="ctc" inputMode="numeric" defaultValue={sp.ctc ?? ""} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="kind">Kind</label><select id="kind" name="kind" defaultValue={kind} className={inputCls}>{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><button className={btnPrimary}>Simulate</button></div>
        </form>
        {simErr && <p role="alert" className="mt-3 text-[13px] text-cx-bad">{simErr}</p>}
      </Section>

      {sim && (
        <>
          <div className={kpiStrip}>
            <Kpi label="Tier of this CTC" value={TIER_LABEL[sim.tier] ?? sim.tier} />
            <Kpi label="Students checked" value={sim.students} />
            <Kpi label="Could take it" value={sim.allowed} sub={sim.upgrades ? `${sim.upgrades} as an upgrade` : undefined} />
            <Kpi label="Blocked" value={sim.blocked} />
            <Kpi label="Already hold an offer" value={sim.with_offer} />
          </div>
          {sim.by_reason.length > 0 && (
            <Section title="Why students are blocked" flush>
              <Table head={[{ label: "Reason" }, { label: "Students", right: true }]}>
                {sim.by_reason.map((r) => <tr key={r.reason}><td className={td}>{r.reason}</td><td className={`${td} text-right tabular-nums`}>{r.n}</td></tr>)}
              </Table>
            </Section>
          )}
          <Section title="Students holding offers or blocked" desc="At most 200 rows." flush>
            {sim.rows.length ? (
              <Table head={[{ label: "Student" }, { label: "Programme" }, { label: "Offers held", right: true }, { label: "Best CTC", right: true }, { label: "Result" }]}>
                {sim.rows.map((r) => (
                  <tr key={r.student_id}>
                    <td className={td}>{r.name} <span className="text-cx-faint">{r.roll_number}</span></td>
                    <td className={td}>{r.programme ?? ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.held}</td>
                    <td className={`${td} text-right tabular-nums`}>{lpa(r.best_ctc)}</td>
                    <td className={td}><Status tone={r.allowed ? "ok" : "bad"}>{r.allowed ? PATH_LABEL[r.path] ?? "Allowed" : "Blocked"}</Status> <span className="text-[12.5px] text-cx-muted">{r.reason}</span></td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Nobody holds an offer or is blocked.</Empty>}
          </Section>
        </>
      )}
    </div>
  );
}
