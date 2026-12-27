import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx, AREAS, AREA_LABEL } from "@/lib/context";
import { PageHeader, Section, Status, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Icon } from "@/components/icons";
import { menuFor, pagesOf } from "@/lib/nav";
import { setArea } from "./actions";

export const metadata = { title: "Settings" };

// The pages of Settings, by what they are for. Which of them a person sees comes from the menu (lib/nav.ts).
const GROUPS: [string, string[]][] = [
  ["People and places", ["/units", "/people", "/tablets", "/machines"]],
  ["Other products", ["/settings/linked", "/settings/campuses", "/settings/group", "/settings/developer"]],
  ["Control", ["/settings/admins", "/audit", "/devices"]],
];
const CAMPUSTWIN = new Set(["hostel", "transport", "library"]);

// Everything that is set up once, and which Operations areas this institution uses. Office, principal, IT coordinator and Operations Head only.
export default async function Settings() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const canEdit = !ctx.readOnly;
  const pages = pagesOf(menuFor(ctx));
  return (
    <>
      <PageHeader title="Settings" />
      <div className="mb-4 grid items-start gap-4 md:grid-cols-3">
        {GROUPS.map(([title, hrefs]) => {
          const list = hrefs.map((h) => pages.find((p) => p.href === h)).filter((p) => !!p);
          return list.length > 0 && (
            <Section key={title} title={title}>
              <ul className="-mx-2">
                {list.map((p) => (
                  <li key={p.href}><Link href={p.href} className="flex min-h-10 items-center gap-3 rounded-[9px] px-2 py-2 text-[13.5px] text-cx-text hover:bg-cx-hover"><Icon name={p.icon} size={18} className="shrink-0 text-cx-muted" />{p.label}</Link></li>
                ))}
              </ul>
            </Section>
          );
        })}
      </div>
      <Section flush title="Areas in use" phone desc="Switching hostel, transport or library off here also hides it in CampusTwin. To add one, ask Eternity.">
        <ul>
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
