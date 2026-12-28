import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Chip, Empty } from "@/components/ui";
import { TEST_STATUS, type OnlineTest } from "@/app/(app)/selection/tests/test-fields";
import { Round } from "./act-row";

/** Online tests on a phone. */
export function PhoneTests({ tests }: { tests: OnlineTest[] }) {
  return (
    <PhoneGroup>
      {tests.length ? tests.map((t) => (
        <PhoneRow key={t.id} href={`/selection/tests/${t.id}`} name={t.name} mark={<Round><b className="text-[15px] tabular-nums text-[#1f6fd6]">{t.sections.reduce((a, s) => a + s.count, 0)}</b></Round>}
          small={<span>{t.duration_min} minutes</span>} end={<Chip tone={t.status === "ready" ? "ok" : t.status === "draft" ? "warn" : "off"}>{TEST_STATUS[t.status] ?? t.status}</Chip>} />
      )) : <li><Empty>No online tests yet</Empty></li>}
    </PhoneGroup>
  );
}
