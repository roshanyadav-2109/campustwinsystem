import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
import { getMine } from "./actions";
import { exportsOf } from "./load";
import { ClosePanel } from "./close-panel";

// Settings > Close the institution (0930). Only the account's main admin: the database answers with nothing for anyone else.
export default async function CloseInstitutionPage() {
  const mine = await getMine();
  return (
    <div>
      <SettingsHead title="Close the institution" />
      {mine.length ? <ClosePanel mine={mine} exports={await exportsOf(mine)} />
        : <None>Only the account&apos;s main admin can close the institution.</None>}
    </div>
  );
}
