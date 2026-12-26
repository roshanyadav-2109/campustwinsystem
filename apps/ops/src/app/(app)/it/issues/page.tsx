import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx as getItCtx } from "@/lib/context";
import { itDesk, itRpc, productLabel } from "@/lib/it";
import { PageHeader, Section, Table, td, Empty, btnGhost } from "@/components/ui";

export const metadata = { title: "Issues" };
export const dynamic = "force-dynamic";

type Row = { key: string; product: string; title: string; count: number; detail: string | null; action: "fix" | "send" | "raise"; owner: unknown };

// Who should fix it, in words. The database sends { kind, role | product | id }, never text.
const ROLE_WORD: Record<string, string> = { head: "Head of the institution", exams: "Exam cell", office: "Office", accounts: "Accounts", hr: "HR" };
function whoFixes(o: unknown): string | null {
  if (typeof o === "string") return o;
  if (!o || typeof o !== "object") return null;
  const { kind, role, product } = o as { kind?: string; role?: string; product?: string };
  if (kind === "main_admin") return "Main admin";
  if (kind === "staff") return "The teacher";
  if (kind === "product" && product) return `${productLabel(product)} team`;
  if (kind === "role" && role) return ROLE_WORD[role] ?? role.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return null;
}

// Current problems across the institution's products (public.it_issues, 0971), for the IT coordinator, the head and the main admin.
export default async function Issues() {
  const ctx = await getItCtx();
  if (!(await itDesk(ctx)).desk) redirect(ctx.itOnly ? "/it" : "/home");
  const r = await itRpc<{ at: string; rows: Row[] }>(ctx, "it_issues", { p_org: ctx.orgId });
  const rows = (r.data?.rows ?? []).filter((x) => Number(x.count) > 0);
  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Issues" sub="Problems across your institution's products right now." />
      <Section flush>
        {r.missing ? <Empty>Not available yet.</Empty> : r.error ? <Empty>{r.error}</Empty> : rows.length ? (
          <Table head={[{ label: "Count", right: true }, { label: "Problem" }, { label: "Product" }, { label: "" }]}>
            {rows.map((x) => {
              const q = new URLSearchParams({ title: x.title, product: x.product, context: JSON.stringify(x) });
              return (
                <tr key={x.key}>
                  <td className={`${td} text-right tabular-nums text-cx-text`}>{x.count}</td>
                  <td className={td}><span className="text-cx-text">{x.title}</span>{x.detail && <span className="block text-[12.5px] text-cx-muted">{x.detail}</span>}{whoFixes(x.owner) && <span className="block text-[12px] text-cx-faint">Who fixes it: {whoFixes(x.owner)}</span>}</td>
                  <td className={td}>{productLabel(x.product)}</td>
                  <td className={`${td} text-right`}><Link className={btnGhost} href={`/it/tickets/new?${q.toString()}`}>Raise to Eternity</Link></td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>Nothing needs a look right now.</Empty>}
      </Section>
    </div>
  );
}
