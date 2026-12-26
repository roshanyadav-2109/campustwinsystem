// One record that is a conversation with an office: a request or a grievance. Its facts in one row, the conversation with the
// reply box under it, and beside it what was answered in the form and the steps it goes through, where there are any.
import { PageHead } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { showValue, when } from "@/components/linkd/request-views";
import { FactBlocks, Facts, None } from "./record-list";
import { ReplyBox, type AskAction } from "./ask-form";
import { Thread } from "./thread";

type Step = { name: string; done?: boolean; now?: boolean; note?: string };

export function RecordTalk({ title, back, facts, first, messages, answers, steps, actions, reply }: {
  title: string; back: { href: string; label: string }; facts: [string, React.ReactNode][];
  first: { body: string | null; at: string }; messages: { id: number; mine: boolean; name: string; body: string; created_at: string }[];
  answers: { label: string; value: unknown }[]; steps: Step[]; actions?: React.ReactNode; reply: { reqRef: string; action: AskAction; label: string } | null;
}) {
  const posts = [
    ...(first.body ? [{ id: "first", name: "You", at: when(first.at), body: first.body }] : []),
    ...messages.map((m) => ({ id: m.id, name: m.mine ? "You" : m.name, at: when(m.created_at), body: m.body })),
  ];
  const aside = answers.length > 0 || steps.length > 0;
  return (
    <div>
      <PageHead title={title} back={back}>{actions}</PageHead>
      <FactBlocks facts={facts} />
      <div className={aside ? "grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]" : ""}>
        <section className="space-y-5" aria-label="Conversation">
          {posts.length ? <Thread posts={posts} /> : <None art="no-messages">No messages yet.</None>}
          {reply && <ReplyBox {...reply} />}
        </section>
        {aside && (
          <div className="space-y-6">
            {steps.length > 0 && (
              <section>
                <h2 className="t-h2 mb-3 text-ink-900">Where it stands</h2>
                <ol className="space-y-2 text-[14px] text-ink-900">
                  {steps.map((s, i) => (
                    <li key={i} className={`flex items-start gap-3 rounded-[8px] px-4 py-3 ${s.now ? "bg-[#d9edff] font-semibold" : "bg-panel"}`} aria-current={s.now ? "step" : undefined}>
                      {s.done ? <Sign kind="ok" size={20} label="Done" /> : <span className="w-5 shrink-0 text-center tabular-nums">{i + 1}</span>}
                      <span className="min-w-0"><span className="block">{s.name}</span>{s.note && <span className="block text-[13px] font-normal">{s.note}</span>}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {answers.length > 0 && <section><h2 className="t-h2 mb-3 text-ink-900">What you filled in</h2><Facts facts={answers.map((a) => [a.label, showValue(a.value) || "Not filled in"])} /></section>}
          </div>
        )}
      </div>
    </div>
  );
}
