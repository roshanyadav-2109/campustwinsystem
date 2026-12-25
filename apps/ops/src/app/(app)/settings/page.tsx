import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx, AREAS, AREA_LABEL } from "@/lib/context";
import { PageHeader, Section, Status, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setArea } from "./actions";

export const metadata = { title: "Settings" };

const CAMPUSTWIN = new Set(["hostel", "transport", "library"]);

// Which Operations areas this institution uses. Office, principal, IT coordinator and Operations Head only.
export default async function Settings() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const canEdit = !ctx.readOnly;
  return (
    <>
      <PageHeader title="Settings" sub="Areas this institution uses.">
        <Link href="/settings/linked" className={btnGhost}>Linked products</Link>
        <Link href="/settings/campuses" className={btnGhost}>Campus links</Link>
        <Link href="/settings/admins" className={btnGhost}>Main admin</Link>
        <Link href="/settings/group" className={btnGhost}>Group</Link>
        <Link href="/settings/developer" className={btnGhost}>Developer</Link>
      </PageHeader>
      <Section flush title="Areas" phone desc="Switching hostel, transport or library off here also hides it in CampusTwin. To add one, ask Eternity.">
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
