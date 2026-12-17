import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { CHANNEL_NAME, EVENT_NAME } from "@/lib/channels";
import { Section, Table, td, Empty, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTemplate } from "./actions";
import { TemplateFields, type Template } from "./template-fields";

export const metadata = { title: "Message templates" };
export const dynamic = "force-dynamic";

export default async function Templates() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("template").select("id, channel, name, subject, body, dlt_id, wa_name, event, is_active, category").eq("org_id", ctx.org.id).order("name");
  const list = (data ?? []) as Template[];
  return (
    <div className="max-w-[1100px] space-y-4">
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Template" }, { label: "Channel" }, { label: "Sent by itself when" }, { label: "" }]}>
            {list.map((t) => (
              <tr key={t.id} className="align-top">
                <td className={td}><span className={t.is_active ? "text-cx-text" : "text-cx-faint"}>{t.name}</span><span className="block max-w-[420px] truncate text-[12.5px] text-cx-muted">{t.subject ?? t.body}</span></td>
                <td className={td}>{CHANNEL_NAME[t.channel] ?? t.channel}</td>
                <td className={td}>{t.event ? EVENT_NAME[t.event] ?? t.event : ""}</td>
                <td className={`${td} text-right`}>
                  <details className="text-left">
                    <summary className={`${btnGhost} cursor-pointer list-none`}>Edit</summary>
                    <div className="mt-3 w-[min(680px,80vw)] rounded-md border border-cx-line bg-cx-card p-4">
                      <ActionForm action={saveTemplate} className="space-y-3"><TemplateFields t={t} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                    </div>
                  </details>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No templates yet.</Empty>}
      </Section>
      <Section title="Add a template">
        <ActionForm action={saveTemplate} reset className="space-y-3"><TemplateFields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
      </Section>
    </div>
  );
}
