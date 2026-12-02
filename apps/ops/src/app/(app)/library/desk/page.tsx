import { libScope, LIB_TABS } from "@/lib/library/data";
import { UnitSwitch, SectionTabs } from "@/lib/library/ui";
import { PageHeader, Section, Empty } from "@/components/ui";
import { DeskClient } from "./desk-client";

export const metadata = { title: "Issue and return" };

export default async function LibraryDesk({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const s = await libScope(await searchParams);
  return (
    <>
      <PageHeader title="Issue and return" />
      <UnitSwitch units={s.branches} current={s.branch?.id ?? null} base="/library/desk" label="Branch" />
      <SectionTabs items={LIB_TABS} at="/library/desk" qs={s.qs} />
      <Section>{s.branch ? <DeskClient key={s.branch.id} branch={s.branch.id} canAct={s.canAct} /> : <Empty>No branch yet. Ask the office to add you under Units.</Empty>}</Section>
    </>
  );
}
