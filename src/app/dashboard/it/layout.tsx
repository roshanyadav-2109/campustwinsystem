import { getItContext } from "@/lib/it";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";

// The IT area (0970-0972): problems, the "why can't they see it" checker and tickets to Eternity.
// For the IT coordinator, the head and the main admin only (the database checks every call too).
export default async function ItLayout({ children }: { children: React.ReactNode }) {
  if (!(await getItContext())) return <><SettingsHead title="IT" /><None>This is for the IT coordinator. The head and the main admin see it too.</None></>;
  return children;
}
