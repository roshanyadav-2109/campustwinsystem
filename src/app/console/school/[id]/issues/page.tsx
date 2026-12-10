import { notFound } from "next/navigation";
import { consoleCanRead } from "@/lib/support";
import { csmIssues, PRODUCT_NAME } from "@/lib/csm";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";

// The institution's Issues page, as its IT coordinator sees it (0971): counts only.
export default async function CsmIssuesPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await consoleCanRead(id);
  if (!user) notFound();
  const d = await csmIssues(user.email, id);
  const rows = d.rows ?? [];
  return (
    <div>
      <ZoneHeader title="Issues" sub="What the institution's IT coordinator sees now, across every product." />
      <Section flush>
        {d.error ? <p className="px-5 py-6 text-[13px] text-cx-muted">{d.error}</p> : rows.length === 0 ? <p className="px-5 py-6 text-[13px] text-cx-muted">No problems right now.</p> : (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => (
              <li key={r.key} className="flex items-baseline gap-4 px-5 py-3">
                <span className="w-10 shrink-0 text-right text-[16px] font-semibold tabular-nums text-cx-text">{r.count}</span>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-cx-text">{r.title}</p>
                  <p className="text-[12px] text-cx-muted">{PRODUCT_NAME[r.product] ?? r.product}{r.detail ? `. ${r.detail}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
