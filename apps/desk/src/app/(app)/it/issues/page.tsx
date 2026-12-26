import Link from "next/link";
import { requireIt } from "@/lib/context";
import { itRpc, PRODUCT_NAME, type Issue } from "@/lib/it";
import { PageHeader, Section, Empty, btnGhost } from "@/components/ui";

export const metadata = { title: "Problems" };
export const dynamic = "force-dynamic";

// Who should fix it, in words. The database sends { kind, role | product | id }, never text.
const ROLE_WORD: Record<string, string> = { head: "Head of the institution", exams: "Exam cell", office: "Office", accounts: "Accounts", hr: "HR" };
function whoFixes(o: unknown): string | null {
  if (typeof o === "string") return o;
  if (!o || typeof o !== "object") return null;
  const { kind, role, product } = o as { kind?: string; role?: string; product?: string };
  if (kind === "main_admin") return "Main admin";
  if (kind === "staff") return "The teacher";
  if (kind === "product" && product) return `${PRODUCT_NAME[product] ?? product} team`;
  if (kind === "role" && role) return ROLE_WORD[role] ?? role.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return null;
}

// Current problems across the institution's Eternity products (public.it_issues, 0971). Each row can be raised to Eternity
// as a ticket, the form filled in from the row.
export default async function Issues() {
  const ctx = await requireIt();
  const r = await itRpc<{ at: string; rows: Issue[] }>(ctx, "it_issues", { p_org: ctx.org.id });
  const rows = r.data?.rows ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Problems" back={ctx.itOnly ? undefined : { href: "/settings", label: "Settings" }} />
      <Section flush>
        {r.missing ? <Empty>Not available yet.</Empty>
          : r.error ? <p role="alert" className="px-5 py-4 text-[13.5px] text-cx-bad">{r.error}</p>
          : !rows.length ? <Empty>No problems now.</Empty>
          : (
            <ul className="divide-y divide-cx-line">
              {rows.map((i) => {
                const q = new URLSearchParams({ title: i.title, product: i.product in PRODUCT_NAME ? i.product : "other", context: JSON.stringify(i) });
                return (
                  <li key={i.key} className="flex flex-wrap items-start gap-3 px-5 py-3">
                    <span className="min-w-[2.5rem] text-[18px] font-semibold tabular-nums text-cx-text">{i.count}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-medium text-cx-text">{i.title}</p>
                      <p className="text-[12.5px] text-cx-muted">{PRODUCT_NAME[i.product] ?? i.product}{whoFixes(i.owner) ? `, ${whoFixes(i.owner)}` : ""}</p>
                      {i.detail && <p className="mt-0.5 text-[13px] text-cx-text-2">{i.detail}</p>}
                    </div>
                    <Link href={`/it/tickets/new?${q.toString()}`} className={btnGhost}>Ask Eternity</Link>
                  </li>
                );
              })}
            </ul>
          )}
      </Section>
    </div>
  );
}
