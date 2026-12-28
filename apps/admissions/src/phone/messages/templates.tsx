import { Chip } from "@/components/ui";
import { SourceMark } from "@/components/dash/marks";
import { Panel } from "@/components/panel";

type Row = { id: number; name: string; kind: string; line: string; off: boolean; sheet: React.ReactNode };
/** Message templates on a phone: the whole row opens it for editing. */
export function PhoneTemplates({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y divide-cx-line">
      {rows.map((t) => (
        <li key={t.id}>
          <Panel title={t.name} label={`Edit ${t.name}`} wide className="flex min-h-[66px] w-full items-center gap-3 px-4 py-2.5 text-left active:bg-[#f1f7ff]" button={<>
            <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#f4f5fb]"><SourceMark kind={t.kind} size={20} /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold leading-5">{t.name}</span><span className="mt-0.5 block truncate text-[13px] font-normal text-cx-text-2">{t.line}</span></span>
            {t.off && <Chip tone="off">Not in use</Chip>}
          </>}>{t.sheet}</Panel>
        </li>
      ))}
    </ul>
  );
}
