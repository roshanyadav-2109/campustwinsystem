import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHead } from "@/ui/parts";

// Twin, the AI assistant: not switched on yet, so the page says so and what it will be asked. Nothing here pretends to work.
export default async function TwinPage() {
  const denied = await guardTab("/dashboard/twin");
  if (denied) return denied;
  const ideas = ["Which students need extra help this week?", "Summarise today's attendance", "Draft a notice for the parents of Class VIII"];
  // money is suggested only to those who may see it (owner: principals and heads of department see none)
  const session = await getSession();
  if (session?.staffRole === "office" || session?.staffRole === "management" || session?.accessTypes.includes("finance_head")) ideas.push("Show fee dues by class");
  return (
    <div>
      <PageHead title="Twin" />
      <section className="flex w-fit max-w-[640px] flex-wrap items-start gap-5 rounded-[8px] bg-panel px-6 py-5">
        <div className="min-w-0">
          <h2 className="mb-3 text-[17px] font-semibold">Twin AI and Twin Agent are coming soon</h2>
          <p className="mb-2">You will be able to ask, for example</p>
          <ul className="space-y-2">{ideas.map((t) => <li key={t} className="rounded-[8px] bg-white px-4 py-2.5">{t}</li>)}</ul>
        </div>
      </section>
    </div>
  );
}
