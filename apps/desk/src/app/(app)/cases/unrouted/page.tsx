import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { routeCase } from "../actions";

export const metadata = { title: "Cases to send to a committee" };
export const dynamic = "force-dynamic";

export default async function Unrouted() {
  const { db, org } = await requireAdmin();
  const l = loose(db);
  const [{ data: rows }, { data: cm }] = await Promise.all([l.rpc("unrouted_cases", { p_org: org.id }), l.from("committee").select("id, name").eq("org_id", org.id).eq("active", true).order("name")]);
  const list = (rows ?? []) as { id: number; ref: string | null; number: number; created_at: string }[];
  return (
    <div>
      <PageHeader back={{ href: "/cases", label: "Cases" }} title="Cases to send to a committee" sub="You see only the number. The committee reads the case." />
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Number" }, { label: "Received" }, { label: "Send to" }]}>
            {list.map((r) => (
              <tr key={r.id} className="border-b border-cx-line last:border-0">
                <td className={td}>{r.ref ?? `#${r.number}`}</td><td className={td}>{fmtWhen(r.created_at)}</td>
                <td className={td}>
                  <ActionForm action={routeCase} className="flex gap-2">
                    <input type="hidden" name="ticket" value={r.id} />
                    <label className="text-[12.5px] text-cx-muted" htmlFor={`c${r.id}`}>Committee</label>
                    <select id={`c${r.id}`} name="committee" className={inputCls} required>{((cm ?? []) as { id: number; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                    <Submit className={btnGhost}>Send</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Every case is with a committee.</Empty>}
      </Section>
    </div>
  );
}
