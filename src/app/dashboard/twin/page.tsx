import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";

// Twin, the AI assistant: the interface only for now; asking is switched on later.
export default async function TwinPage() {
  const denied = await guardTab("/dashboard/twin");
  if (denied) return denied;
  const ideas = ["Which students need extra help this week?", "Summarise today's attendance", "Draft a notice for the parents of Class VIII", "Show fee dues by class"];
  return (
    <div className="space-y-4">
      <PageHeader title="Twin" description="Your AI assistant for the institution. Ask about students, attendance, marks, fees and more." />
      <div className="flex min-h-[420px] flex-col rounded-md border border-hair bg-white">
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <span aria-hidden className="h-12 w-12 rounded-xl bg-gradient-to-br from-[#F5B82E] to-[#E8772E]" />
          <p className="text-[15px] font-medium text-ink-900">Ask Twin anything about your institution</p>
          <div className="flex max-w-xl flex-wrap justify-center gap-2">
            {ideas.map((t) => <span key={t} className="rounded-sm border border-hair px-3 py-1.5 text-[13px] text-ink-700">{t}</span>)}
          </div>
        </div>
        <form className="flex items-center gap-2 border-t border-hair p-3">
          <input className="h-10 flex-1 rounded-sm border border-hair px-3 text-[14px] outline-none focus:border-ink-500" placeholder="Ask Twin…" aria-label="Ask Twin" />
          <button type="button" disabled className="h-10 cursor-not-allowed rounded-sm bg-ink-900 px-4 text-[14px] font-medium text-white opacity-40" title="Coming soon">Send</button>
        </form>
      </div>
      <p className="text-[12px] text-ink-500">Twin is coming soon.</p>
    </div>
  );
}
