import { requireHead } from "@/lib/context";
import { PageHeader, Section, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ImportForm } from "./import-form";
import { importLegacy } from "../actions";

export const metadata = { title: "Import enquiries" };
export const dynamic = "force-dynamic";

const col = (name: string, need?: boolean) => <span key={name} className={`rounded-md px-2.5 py-1 text-[12.5px] font-medium ${need ? "bg-[#e8f2fe] text-[#1f6fd6]" : "bg-[#eff1f5] text-[#565c6b]"}`}>{name}</span>;

// Lists from fairs, school visits, aggregators or a spreadsheet, and the one-time copy of CampusTwin's old enquiries.
export default async function Import() {
  await requireHead();
  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Import enquiries" back={{ href: "/leads", label: "All enquiries" }} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="From a file">
          <p className="mb-2 text-[13px] text-cx-text-2">Columns named in the first row, up to 2,000 rows</p>
          <div className="mb-2 flex flex-wrap items-center gap-2"><span className="w-[64px] text-[12.5px] text-cx-muted">Needed</span>{col("name", true)}{col("phone or email", true)}</div>
          <div className="mb-2 flex flex-wrap items-center gap-2"><span className="w-[64px] text-[12.5px] text-cx-muted">Optional</span>{["email", "city", "state", "programme", "source", "note"].map((c) => col(c))}</div>
          <p className="mb-5 text-[12.5px] text-cx-muted">Programme is the programme code, source is a source name from Set-up.</p>
          <ImportForm />
        </Section>
        <Section title="From CampusTwin">
          <p className="mb-4 text-[13px] text-cx-text-2">Old enquiries and their notes. Running it again copies only new ones.</p>
          <ActionForm action={importLegacy}><Submit className={btnGhost} pending="Copying">Copy old enquiries</Submit></ActionForm>
        </Section>
      </div>
    </div>
  );
}
