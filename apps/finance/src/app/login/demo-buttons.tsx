import { ActionForm, Submit } from "@/components/action-form";
import { DEMO_ROLES } from "@/lib/demo";
import { demoSignIn } from "./demo-actions";

// One button per role: a fictional education trust with three months of books, to look around without signing up.
export function DemoButtons() {
  return (
    <section className="mt-6" aria-labelledby="demo-heading">
      <h2 id="demo-heading" className="text-[14px] font-semibold text-cx-text">Try a demo role</h2>
      <p className="mb-3 mt-0.5 text-[12.5px] leading-5 text-cx-muted">A fictional education trust with invoices, bills, receipts, payments and approvals waiting. Pick a role to look around; nothing here is real, and the demo resets every night.</p>
      <div className="grid grid-cols-1 gap-2">
        {DEMO_ROLES.map((r) => (
          <ActionForm key={r.key} action={demoSignIn}>
            <input type="hidden" name="role" value={r.key} />
            <Submit pending="Signing in" className="flex w-full flex-col items-start rounded-md border border-cx-line bg-cx-card px-3 py-2 text-left hover:bg-cx-raised disabled:opacity-60">
              <span className="text-[13.5px] font-medium text-cx-text">{r.label}</span>
              <span className="text-[12px] text-cx-muted">{r.note}</span>
            </Submit>
          </ActionForm>
        ))}
      </div>
    </section>
  );
}
