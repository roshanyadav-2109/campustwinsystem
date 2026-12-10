import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { APPROVAL_KINDS } from "@/lib/access";
import { Section, inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/remember";
import { saveRule } from "./actions";

export const metadata = { title: "Approval rules" };
export const dynamic = "force-dynamic";

type Policy = { kind: string; required: boolean; threshold: number | null; checker_role: string };

// Built-in rules (used until the owner sets one): the same as fin._approval_rule in the database.
const DEFAULT: Record<string, { mode: "always" | "above" | "off"; threshold: number | null }> = {
  payment: { mode: "above", threshold: 50000 }, journal: { mode: "off", threshold: null }, master_edit: { mode: "off", threshold: null },
  voucher_cancel: { mode: "off", threshold: null },
};

export default async function Approvals() {
  const ctx = await requireOwnerOrHead();
  const { data } = await loose(ctx.db).from("approval_policy").select("kind, required, threshold, checker_role").eq("org_id", ctx.org.id);
  const set = new Map(((data ?? []) as Policy[]).map((p) => [p.kind, p]));
  const canEdit = ctx.isOwner || ctx.isHead;
  return (
    <Section title="When a second person must approve" desc="The person who asks can never approve their own request: the database refuses it. An approver (or Finance Head) decides on the Approvals page." flush>
      <ul className="divide-y divide-cx-line">
        {APPROVAL_KINDS.map((k) => {
          const p = set.get(k.kind);
          const d = DEFAULT[k.kind] ?? { mode: "always" as const, threshold: null };
          const mode = p ? (!p.required ? "off" : p.threshold === null ? "always" : "above") : d.mode;
          const threshold = p ? p.threshold : d.threshold;
          const checker = p?.checker_role ?? (k.head ? "finance_head" : "approver");
          return (
            <li key={k.kind} className="px-5 py-3">
              <ActionForm action={saveRule} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <input type="hidden" name="kind" value={k.kind} />
                <div className="min-w-[220px] flex-1">
                  <p className="text-[14px] font-medium text-cx-text">{k.label}</p>
                  <p className="text-[12.5px] text-cx-muted">{k.hint}{!p && " (built-in rule)"}</p>
                </div>
                <label htmlFor={`m-${k.kind}`} className="sr-only">When</label>
                <select id={`m-${k.kind}`} name="mode" defaultValue={mode} disabled={!canEdit} className={`${inputBase} w-auto`}>
                  <option value="always">Always needs approval</option>
                  <option value="above">Above an amount</option>
                  <option value="off">Never</option>
                </select>
                <RequireWhen field="mode" values={["above"]} className="flex items-center gap-2"><label htmlFor={`t-${k.kind}`} className="text-[12.5px] text-cx-muted">Amount in rupees</label>
                <input id={`t-${k.kind}`} name="threshold" data-req inputMode="decimal" placeholder="Amount" defaultValue={threshold ?? ""} disabled={!canEdit} className={`${inputBase} w-28 tabular-nums`} /></RequireWhen>
                {!k.head && (
                  <>
                    <label htmlFor={`c-${k.kind}`} className="sr-only">Decided by</label>
                    <select id={`c-${k.kind}`} name="checker" defaultValue={checker} disabled={!canEdit} className={`${inputBase} w-auto`}>
                      <option value="approver">Approver</option>
                      <option value="finance_head">Finance Head</option>
                    </select>
                  </>
                )}
                {canEdit && <Submit className={btnGhost} pending="Saving">Save</Submit>}
              </ActionForm>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
