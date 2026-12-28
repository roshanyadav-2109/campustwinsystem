import { Chip, type Tone } from "@/components/ui";
import { Logo, SourceMark } from "@/components/dash/marks";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

type Site = { id: number; name: string; kind: string; logo: string | null; on: boolean; sheet: React.ReactNode };
type Got = { site: string; when: string; result: string; tone: Tone };
const mark = (logo: string | null) => <PhoneMark>{logo ? <Logo file={logo} size={24} /> : <SourceMark kind="web_form" size={24} />}</PhoneMark>;
/** Other sites on a phone: the sites, then what arrived. */
export function PhoneFeeds({ sites, got, title, all }: { sites: Site[]; got: Got[]; title: string; all?: React.ReactNode }) {
  return (
    <div className="space-y-4">
      {sites.length > 0 && <PhoneGroup>{sites.map((s) => <PhoneSheetRow key={s.id} name={s.name} mark={mark(s.logo)} small={<span>{s.kind}</span>} end={<Chip tone={s.on ? "ok" : "off"}>{s.on ? "On" : "Off"}</Chip>}>{s.sheet}</PhoneSheetRow>)}</PhoneGroup>}
      {got.length > 0 && <PhoneGroup title={title} right={all}>{got.map((g, i) => <PhoneRow key={i} name={g.site} small={<span>{g.when}</span>} end={<Chip tone={g.tone}>{g.result}</Chip>} />)}</PhoneGroup>}
    </div>
  );
}
