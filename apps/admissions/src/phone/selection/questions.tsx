import { PhoneGroup } from "@/phone/list";
import { Empty } from "@/components/ui";

type Q = { id: number; pool: string; prompt: string; marks: number; negative: number; is_active: boolean };
/** The question bank on a phone. */
export function PhoneQuestions<T extends Q>({ pools, list, kind, edit }: { pools: string[]; list: T[]; kind: Record<string, string>; edit: (q: T) => React.ReactNode }) {
  if (!pools.length) return <PhoneGroup><li><Empty>No questions yet</Empty></li></PhoneGroup>;
  return (
    <div className="space-y-4">
      {pools.map((p) => (
        <PhoneGroup key={p} title={p} count={list.filter((q) => q.pool === p).length}>
          {list.filter((q) => q.pool === p).map((q) => (
            <li key={q.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={`line-clamp-2 text-[14px] font-medium leading-5 ${q.is_active ? "" : "text-cx-faint"}`}>{q.prompt}</p>
                <p className="mt-1 flex gap-2.5 text-[13px] tabular-nums text-cx-muted"><b className="text-[#0f7f50]">+{q.marks}</b>{Number(q.negative) > 0 && <b className="text-cx-bad">-{q.negative}</b>}<span className="truncate">{q.is_active ? kind[(q as T & { kind: string }).kind] : "Not in use"}</span></p>
              </div>
              {edit(q)}
            </li>
          ))}
        </PhoneGroup>
      ))}
    </div>
  );
}
