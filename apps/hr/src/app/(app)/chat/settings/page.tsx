import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { chatDb } from "@/lib/chat";
import { PageHeader, Section, Empty } from "@/components/ui";
import { SettingsForm, ReportRow } from "./settings-form";

export const metadata = { title: "Chat rules" };

type Report = { id: number; at: string; status: string; reason: string; text: string | null; reporter: string; reported: string | null };

export default async function ChatSettings() {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/chat");
  const { ldb, org } = await chatDb();
  const [s, r] = await Promise.all([ldb.rpc("chat_setting_get", { p_org: org }), ldb.rpc("chat_reports", { p_org: org })]);
  const cfg = s.data ?? { dm_scope: "anyone", team_groups: false, allow_files: true, retention_months: null };
  const reports = (r.data ?? []) as Report[];
  return (
    <div>
      <PageHeader title="Chat rules" sub="Who can start chats, how long messages are kept, and reported messages" />
      <div className="mb-4 rounded-md border border-cx-line bg-cx-card px-5 py-3 text-[13.5px] text-cx-text-2">
        HR cannot read private chats. HR sees only Ask HR questions, its own announcements, and messages people report.
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Settings">
          <SettingsForm cfg={cfg} />
        </Section>
        <Section title="Reported messages" desc="Only the message and the reporter's note are shown">
          {reports.length ? <ul className="divide-y divide-cx-line">{reports.map((x) => <ReportRow key={x.id} r={x} />)}</ul> : <Empty>Nothing reported.</Empty>}
        </Section>
      </div>
    </div>
  );
}
