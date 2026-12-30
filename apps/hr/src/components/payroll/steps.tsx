import { Icon } from "@/components/icons";

const STEPS = ["Prepare", "Send", "Approve", "Pay"];
const DONE: Record<string, number> = { draft: 0, calculated: 1, submitted: 2, approved: 3, paid: 4 };
/** How far this month's salary is: four steps, a tick on each one done, the next one in colour. */
export function PaySteps({ status }: { status: string }) {
  const done = DONE[status];
  if (done === undefined) return null;
  return (
    <ol className="flex w-full" aria-label={done === 4 ? "All steps done" : `Next: ${STEPS[done]}`}>
      {STEPS.map((s, i) => (
        <li key={s} className="relative flex flex-1 flex-col items-center gap-2 text-center" aria-current={i === done ? "step" : undefined}>
          {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[14px] h-[3px] w-full ${i <= done ? "bg-[#16a765]" : "bg-[#e6e8ee]"}`} />}
          <span className={`relative z-[1] flex h-[30px] w-[30px] items-center justify-center rounded-full text-[13px] font-semibold ${i < done ? "bg-[#16a765] text-white" : i === done ? "bg-cx-main text-white" : "bg-[#e6e8ee] text-cx-text-2"}`}>{i < done ? <Icon name="check" size={14} /> : i + 1}</span>
          <span className={`text-[13px] ${i === done ? "font-semibold" : ""}`}>{s}</span>
        </li>
      ))}
    </ol>
  );
}
