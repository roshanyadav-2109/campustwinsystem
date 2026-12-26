import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext, ISSUE_FIX, PRODUCT_LABEL } from "@/lib/it";
import { Facts, Records } from "@/components/student/record-list";
import { Line } from "@/components/student/records";
import { IssueActions } from "@/components/it/issue-actions";
import { ItHead } from "@/components/it/head";

type Issue = { key: string; product: string; title: string; count: number; detail: string | null; action: "fix" | "send" | "raise"; owner: Record<string, unknown> | null };
const NEXT: Record<Issue["action"], string> = { fix: "You can fix it", send: "Tell the person who can", raise: "Ask Eternity" };

// Problems (0971): what is wrong now across every product of the institution, worked out from the records that
// already hold them. Counts only: no marks, no amounts, no grievance details.
export default async function ItIssuesPage() {
  const denied = await guardTab("/dashboard/it");
  if (denied) return denied;
  const ctx = await getItContext();
  if (!ctx) return null;
  const { data, error } = await (await createClient()).rpc("it_issues" as never, { p_org: ctx.org } as never);
  const d = (data ?? {}) as { rows?: Issue[]; error?: string };
  const rows = d.rows ?? [];
  const product = (p: string) => PRODUCT_LABEL[p] ?? p;
  const products = [...new Set(rows.map((r) => r.product))];
  return (
    <div>
      <ItHead at="" />
      {error || d.error ? <Line bad>{d.error ?? "The list could not be loaded. Try again."}</Line> : (
        <Records art="all-done" label="Problems now" none="No problems right now."
          filters={products.length > 1 ? [{ key: "product", label: "Product", options: [{ value: "", label: "All" }, ...products.map((p) => ({ value: p, label: product(p) }))] }] : []}
          columns={[{ label: "Problem", width: "42%" }, { label: "How many", align: "right" }, { label: "Where" }, { label: "What to do" }]}
          rows={rows.map((r) => {
            const href = r.action === "fix" ? ISSUE_FIX[r.key] ?? null : null;
            return { id: r.key, name: r.title, tags: { product: r.product }, cells: [r.title, r.count, product(r.product), r.action === "fix" && !href ? NEXT.raise : NEXT[r.action]],
              body: <div className="space-y-6"><Facts facts={[["How many", r.count], ["Where", product(r.product)], ["More", r.detail]]} /><IssueActions issue={r} fixHref={href} /></div> };
          })} />
      )}
    </div>
  );
}
