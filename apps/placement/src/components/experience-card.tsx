import { Section, Status } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { DIFFICULTY, EXP_STATUS, type Experience } from "@/lib/experience";

const Fact = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div><dt className="text-[12px] text-cx-muted">{label}</dt><dd className="text-[13.5px] text-cx-text">{value}</dd></div>
);
const Part = ({ label, text }: { label: string; text: string | null }) => text ? (
  <div><h3 className="text-[12.5px] font-medium text-cx-muted">{label}</h3><p className="mt-0.5 whitespace-pre-line break-words text-[13.5px] text-cx-text">{text}</p></div>
) : null;

export function ExperienceCard({ e, status, children }: { e: Experience; status?: boolean; children?: React.ReactNode }) {
  const [tone, label] = EXP_STATUS[e.status];
  return (
    <Section title={`${e.company}, ${e.role}`} right={status ? <Status tone={tone}>{label}</Status> : undefined}>
      <div className="space-y-3">
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <Fact label="How hard" value={DIFFICULTY[e.difficulty]} />
          {e.selected !== null && <Fact label="Result" value={e.selected ? "Selected" : "Not selected"} />}
          {e.batch && <Fact label="Batch" value={e.batch} />}
          {e.name && <Fact label="Written by" value={e.name} />}
          <Fact label="Written on" value={fmtDate(e.on)} />
        </dl>
        <Part label="Rounds" text={e.rounds} />
        <Part label="Questions asked" text={e.questions} />
        <Part label="Advice" text={e.tips} />
        {e.status === "rejected" && <Part label="Why it was sent back" text={e.reason} />}
        {children}
      </div>
    </Section>
  );
}
