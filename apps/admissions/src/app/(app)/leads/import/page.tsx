import { requireHead } from "@/lib/context";
import { PageHeader, Section, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ImportForm } from "./import-form";
import { importLegacy } from "../actions";

export const metadata = { title: "Import enquiries" };
export const dynamic = "force-dynamic";

// Lists from fairs, school visits, aggregators or a spreadsheet, and the one-time copy of CampusTwin's old enquiries.
export default async function Import() {
  await requireHead();
  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader title="Import enquiries" sub="Up to 2,000 rows at a time. People who already enquired this cycle are not added twice." />
      <Section title="From a file">
        <ImportForm />
        <div className="mt-5 text-[12.5px] leading-5 text-cx-muted">
          <p>The first row names the columns. Needed: <b className="font-medium text-cx-text-2">name</b> and <b className="font-medium text-cx-text-2">phone</b> (or email). Optional: email, city, state, programme (the programme code), source (a source name from Set-up), note.</p>
          <p className="mt-1">New enquiries go to counsellors by your assignment rules.</p>
        </div>
      </Section>
      <Section title="From CampusTwin" desc="Copies the enquiries your campuses kept in CampusTwin before Admissions, with their follow-up notes. Run it again later to copy only new ones.">
        <ActionForm action={importLegacy}><Submit className={btnGhost} pending="Copying">Copy old enquiries</Submit></ActionForm>
      </Section>
    </div>
  );
}
