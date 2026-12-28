import { Chip } from "@/components/ui";
import { Letter, SourceMark } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Open = { id: number; name: string; from: string; problem: React.ReactNode; sheet: React.ReactNode };
type Done = { id: number; name: string; small: string; label: string; tone: "ok" | "info" | "bad" };
/** Entries from other sites on a phone: the whole row opens the sheet that decides. */
export function PhoneFeeds({ open, done }: { open: Open[]; done: Done[] }) {
  return (
    <div className="space-y-4">
      {open.length > 0 && (
        <PhoneGroup title="To check" count={open.length}>
          {open.map((i) => (
            <li key={i.id}>
              <Panel title={i.name} label={`Check ${i.name}`} className="flex min-h-[66px] w-full items-center gap-3 px-4 py-2.5 text-left active:bg-[#f2f5ff]" button={<>
                <Letter name={i.name} size={42} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold leading-5">{i.name}</span><span className="mt-0.5 flex items-center gap-1.5 text-[13px] font-normal text-cx-text-2"><SourceMark kind="aggregator" name={i.from} size={14} /><span className="truncate">{i.from}</span></span><span className="mt-1 block">{i.problem}</span></span>
              </>}>{i.sheet}</Panel>
            </li>
          ))}
        </PhoneGroup>
      )}
      {done.length > 0 && (
        <PhoneGroup title="Handled lately">
          {done.map((i) => <PhoneRow key={i.id} name={i.name} small={<span>{i.small}</span>} end={<Chip tone={i.tone}>{i.label}</Chip>} />)}
        </PhoneGroup>
      )}
    </div>
  );
}
