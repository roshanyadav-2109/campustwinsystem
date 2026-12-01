import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty } from "@/components/ui";
import { DeskClient } from "./desk-client";

export const metadata = { title: "Issue and return" };

export default async function LibraryDesk({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await libScope(await searchParams);
  return (
    <>
      <PageHeader title="Issue and return" sub="Works with a barcode or RFID reader (it types the code and presses Enter) or by hand." />
      <UnitSwitch units={s.branches} current={s.branch?.id ?? null} base="/library/desk" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/desk" qs={s.qs} />
      <Section>{s.branch ? <DeskClient key={s.branch.id} branch={s.branch.id} canAct={s.canAct} /> : <Empty>No library branch is assigned to you yet.</Empty>}</Section>
    </>
  );
}
