import { Panel } from "@/components/panel";
import { Letter } from "@/components/dash/marks";

/** A line of a phone list whose whole width opens a sheet from below. */
export function PhoneSheetRow({ name, title, mark, small, end, below, children }: { name: string; title?: string; mark?: React.ReactNode; small?: React.ReactNode; end?: React.ReactNode; below?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li>
      <Panel title={title ?? name} wide className="flex min-h-[66px] w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left active:bg-[#f2f5ff]" button={<>
        {mark ?? <Letter name={name} size={42} />}
        <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold leading-5">{name}</span>{small && <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-cx-text-2 [&>span]:truncate">{small}</span>}{below}</span>
        {end && <span className="flex shrink-0 flex-col items-end gap-1 text-right text-[12.5px]">{end}</span>}
      </>}>{children}</Panel>
    </li>
  );
}
/** A round or square holder for a logo or drawing at the start of a row. */
export const PhoneMark = ({ children, tint = "bg-[#f2f5ff]" }: { children: React.ReactNode; tint?: string }) => <span aria-hidden="true" className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full ${tint}`}>{children}</span>;
