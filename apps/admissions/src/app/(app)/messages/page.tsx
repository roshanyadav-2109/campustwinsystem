import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { CHANNEL_NAME, EVENT_NAME } from "@/lib/channels";
import { Section, Table, td, tdHide, Empty, Chip, btnPrimary, btnGhost } from "@/components/ui";
import { SourceMark } from "@/components/dash/marks";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTemplate } from "./actions";
import { TemplateFields, type Template } from "./template-fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneTemplates } from "@/phone/messages/templates";

export const metadata = { title: "Message templates" };
export const dynamic = "force-dynamic";
const KIND: Record<string, string> = { email: "email", sms: "phone", whatsapp: "whatsapp" };

export default async function Templates() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("template").select("id, channel, name, subject, body, dlt_id, wa_name, event, is_active, category").eq("org_id", ctx.org.id).order("name");
  const list = (data ?? []) as Template[];
  const edit = (t: Template) => <ActionForm action={saveTemplate} className="space-y-4"><TemplateFields t={t} /><Submit className={btnPrimary}>Save</Submit></ActionForm>;
  const phone = await onPhone();
  return (
    <Section title="Templates" flush right={
      <Panel button="Add template" title="Add template" className={btnPrimary} wide>
        <ActionForm action={saveTemplate} reset className="space-y-4"><TemplateFields /><Submit className={btnPrimary} pending="Adding">Add template</Submit></ActionForm>
      </Panel>
    }>
      {phone && list.length ? (
        <PhoneTemplates rows={list.map((t) => ({ id: t.id, name: t.name, kind: KIND[t.channel] ?? "other", line: t.event ? `Goes when: ${EVENT_NAME[t.event] ?? t.event}` : t.subject ?? t.body, off: !t.is_active, sheet: edit(t) }))} />
      ) : list.length ? (
        <Table head={[{ label: "Template" }, { label: "Channel", hide: true }, { label: "Sent by itself when", hide: true }, { label: <span className="sr-only">Edit</span>, right: true }]}>
          {list.map((t) => (
            <tr key={t.id}>
              <td className={`${td} max-w-[220px] md:max-w-[440px]`}>
                <span className="flex min-w-0 items-center gap-3">
                  <SourceMark kind={KIND[t.channel] ?? "other"} size={20} />
                  <span className="min-w-0"><span className={`block truncate text-[13.5px] font-medium ${t.is_active ? "" : "text-cx-muted"}`}>{t.name}</span><span className="block truncate text-[12.5px] text-cx-muted">{t.subject ?? t.body}</span></span>
                  {!t.is_active && <Chip tone="off">Not in use</Chip>}
                </span>
              </td>
              <td className={tdHide}>{CHANNEL_NAME[t.channel] ?? t.channel}</td>
              <td className={tdHide}>{t.event ? <Chip tone="info">{EVENT_NAME[t.event] ?? t.event}</Chip> : null}</td>
              <td className={`${td} text-right`}>
                <Panel button="Edit" title={t.name} label={`Edit ${t.name}`} wide>
                  {edit(t)}
                </Panel>
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No templates yet</Empty>}
    </Section>
  );
}
