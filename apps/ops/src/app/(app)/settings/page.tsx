import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx, AREAS, AREA_LABEL } from "@/lib/context";
import { PageHeader, Section, Status, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setArea } from "./actions";

export const metadata = { title: "Settings" };

const CAMPUSTWIN = new Set(["hostel", "transport", "library"]);

// Which Operations areas this institution uses. Office, principal, ERP coordinator and Operations Head only.
export default async function Settings() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const canEdit = !ctx.readOnly;
  return (
    <>
      <PageHeader title="Settings" sub="Operations areas this institution uses. Every change is recorded under Activity.">
        <Link href="/settings/linked" className={btnGhost}>Linked products</Link>
      </PageHeader>
      <Section flush title="Areas" desc="Hostel, transport and library are CampusTwin modules of your plan: switching one off here also hides it in CampusTwin for staff, students and families. To add one, ask Eternity.">
        <ul className="divide-y divide-cx-line">
          {AREAS.map((a) => {
            const on = !!ctx.modules[a];
            return (
              <li key={a} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13.5px]">
                <span className="text-cx-text">{AREA_LABEL[a]}{CAMPUSTWIN.has(a) && <span className="ml-1.5 text-[12px] text-cx-muted">CampusTwin module</span>}</span>
                <span className="flex items-center gap-3">
                  <Status tone={on ? "ok" : "off"}>{on ? "On" : "Off"}</Status>
                  {canEdit && (
                    <ActionForm action={setArea}>
                      <input type="hidden" name="area" value={a} /><input type="hidden" name="on" value={on ? "0" : "1"} />
                      <Submit className={btnGhost} pending="Saving">{on ? "Switch off" : "Switch on"}</Submit>
                    </ActionForm>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}
