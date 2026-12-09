import { PageHeader } from "@/components/ui/page-header";
import { getMine } from "./actions";
import { exportsOf } from "./load";
import { ClosePanel } from "./close-panel";

// Settings > Close the institution (0930). Only the account's main admin: the database answers with nothing for anyone else.
export default async function CloseInstitutionPage() {
  const mine = await getMine();
  return (
    <div className="space-y-5">
      <PageHeader title="Close the institution" description="Close a campus or the whole account, restore it, and download its records." />
      {mine.length ? <ClosePanel mine={mine} exports={await exportsOf(mine)} />
        : <p className="text-[14px] text-ink-500">Only the account&apos;s main admin can close the institution.</p>}
    </div>
  );
}
