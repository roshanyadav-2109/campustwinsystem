import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { getItContext, ISSUE_FIX, PRODUCT_LABEL } from "@/lib/it";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { IssueActions } from "@/components/it/issue-actions";

type Issue = { key: string; product: string; title: string; count: number; detail: string | null; action: "fix" | "send" | "raise"; owner: Record<string, unknown> | null };

// Issues (0971): current problems across every product of the institution, worked out now from the records that
// already hold them. Counts only: no marks, no amounts, no grievance details.
export default async function ItIssuesPage() {
  const denied = await guardTab("/dashboard/it");
  if (denied) return denied;
  const ctx = await getItContext();
  if (!ctx) return null;
  const { data, error } = await (await createClient()).rpc("it_issues" as never, { p_org: ctx.org } as never);
  const d = (data ?? {}) as { rows?: Issue[]; error?: string };
  if (error || d.error) return <p className="text-[14px] text-down">{d.error ?? "The list could not be loaded. Try again."}</p>;
  const rows = d.rows ?? [];
  if (!rows.length) return <Card><EmptyState art="all-done" title="No problems right now" hint="Machines, messages, links, imports, sign-ins and results all look fine." /></Card>;
  return (
    <Card>
      <ul className="divide-y divide-hair">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="w-10 shrink-0 text-right text-[18px] font-semibold tabular-nums text-ink-900">{r.count}</span>
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-ink-900">{r.title}</p>
                <p className="text-[12.5px] text-ink-500">{PRODUCT_LABEL[r.product] ?? r.product}{r.detail ? `. ${r.detail}` : ""}</p>
              </div>
            </div>
            <IssueActions issue={r} fixHref={r.action === "fix" ? ISSUE_FIX[r.key] ?? null : null} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
