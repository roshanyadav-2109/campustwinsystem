import { SourceMark } from "@/components/dash/marks";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { id: number; href?: string; name: string; kind: string; when: string; status: React.ReactNode; error: string | null; retry: React.ReactNode };
/** Sent and waiting on a phone. */
export function PhoneOutbox({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((x) => (
        <li key={x.id} className="flex items-center">
          <ul className="min-w-0 flex-1"><PhoneRow href={x.href} name={x.name} small={<><SourceMark kind={x.kind} size={14} /><span>{x.when}</span></>} below={<span className="mt-1 block">{x.status}{x.error && <span className="mt-0.5 block text-[12px] text-cx-muted">{x.error}</span>}</span>} /></ul>
          {x.retry && <div className="shrink-0 pr-3">{x.retry}</div>}
        </li>
      ))}
    </PhoneGroup>
  );
}
