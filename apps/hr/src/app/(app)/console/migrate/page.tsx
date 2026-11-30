import { requireOperator } from "@/lib/context";
import { serviceClient } from "@/lib/service";
import { fmtDate } from "@/lib/format";
import { inr } from "@/lib/payroll";
import { Section, Table, td, Empty, Status, inputBase, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { applyMove, moveHistory } from "./actions";

export const metadata = { title: "CampusTwin history" };
export const dynamic = "force-dynamic";

type Candidate = { school_id: number; school_name: string; org_id: string; staff: number; payslips: number; last_moved: string | null };

// Eternity's own team only (the console layout checks). Shows what a copy would do before anything is written.
export default async function Migrate({ searchParams }: { searchParams: Promise<{ school?: string }> }) {
  await requireOperator();
  const sp = await searchParams;
  const { data, error } = await serviceClient("hr").rpc("console_migration_candidates");
  const list = (data ?? []) as Candidate[];
  const pick = Number(sp.school);
  const chosen = list.find((c) => c.school_id === pick);
  const preview = chosen ? await moveHistory(chosen.school_id, false) : null;
  const rep = preview?.report;

  return (
    <div className="space-y-4">
      <Section title="Move CampusTwin payroll history" desc="One school at a time. Copies staff (matched by email) as employees, and old salary structures and payslips into a read-only archive. It is not a live link and not live payroll." flush>
        {error ? <Empty>{error.message}</Empty> : list.length ? (
          <Table head={[{ label: "School" }, { label: "Staff", right: true }, { label: "Payslips", right: true }, { label: "Copied" }, { label: "" }]}>
            {list.map((c) => (
              <tr key={c.school_id}>
                <td className={td}><span className="text-cx-text">{c.school_name}</span></td>
                <td className={`${td} text-right tabular-nums`}>{c.staff}</td>
                <td className={`${td} text-right tabular-nums`}>{c.payslips}</td>
                <td className={td}>{c.last_moved ? <Status tone="ok">{fmtDate(c.last_moved.slice(0, 10))}</Status> : <Status tone="off">Not yet</Status>}</td>
                <td className={`${td} text-right`}><a href={`/console/migrate?school=${c.school_id}`} className="font-medium text-cx-link hover:underline">Check</a></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No school with an HR organisation.</Empty>}
      </Section>

      {chosen && preview?.error && <p role="alert" className="text-[13px] text-cx-bad">{preview.error}</p>}
      {chosen && rep && (
        <Section title={`What copying ${chosen.school_name} would do`} desc="Nothing has been written yet.">
          <dl className="grid gap-x-8 gap-y-2 text-[13.5px] sm:grid-cols-2">
            <div><dt className="text-cx-muted">Staff in CampusTwin</dt><dd className="text-cx-text tabular-nums">{rep.staff.total}</dd></div>
            <div><dt className="text-cx-muted">Matched to an existing employee by email</dt><dd className="text-cx-text tabular-nums">{rep.staff.matched_by_email}</dd></div>
            <div><dt className="text-cx-muted">To be added as employees</dt><dd className="text-cx-text tabular-nums">{rep.staff.to_add}</dd></div>
            <div><dt className="text-cx-muted">Salary structures to archive</dt><dd className="text-cx-text tabular-nums">{rep.salary_structures.in_campustwin} ({rep.salary_structures.archived} already)</dd></div>
            <div><dt className="text-cx-muted">Payslips to archive</dt><dd className="text-cx-text tabular-nums">{rep.payslips.in_campustwin}, net {inr(rep.payslips.net_in_campustwin)} ({rep.payslips.archived} already)</dd></div>
          </dl>
          {rep.staff.left_out.length > 0 && (
            <div className="mt-4">
              <p className="text-[13px] font-medium text-cx-text">Staff who will not be added as employees ({rep.staff.left_out.length}). Their payslips are still archived.</p>
              <ul className="mt-1 space-y-0.5 text-[13px] text-cx-text-2">{rep.staff.left_out.map((s) => <li key={s.staff_id}>{s.name || "(no name)"}: {s.reason}</li>)}</ul>
            </div>
          )}
          <ActionForm action={applyMove} className="mt-5 flex flex-wrap items-end gap-2">
            <input type="hidden" name="school" value={chosen.school_id} />
            <div>
              <label htmlFor="confirm" className="mb-1 block text-[12.5px] font-medium text-cx-text-2">Type copy to confirm</label>
              <input id="confirm" name="confirm" autoComplete="off" className={`${inputBase} w-40`} />
            </div>
            <Submit className={btnPrimary} pending="Copying">Copy now</Submit>
            <a href="/console/migrate" className={btnGhost}>Cancel</a>
          </ActionForm>
          <p className="mt-2 text-[12.5px] text-cx-muted">Running it again later adds nothing that is already there. Employees added here count towards the organisation&apos;s plan.</p>
        </Section>
      )}
    </div>
  );
}
