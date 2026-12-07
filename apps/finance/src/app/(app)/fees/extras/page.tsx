import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setOpsHead } from "../extras-actions";

export const metadata = { title: "Transport and hostel" };

type Extra = { id: number; payer_id: number; kind: string; label: string; period: string; amount: number; from_date: string; to_date: string | null;
  payer: { name: string; admission_no: string } | null };
const KINDS: [string, string, string][] = [
  ["transport", "Transport", "Route amounts set in Operations, split over the instalments of each demand run."],
  ["hostel", "Hostel", "Hostel rent set in Operations (a year or a month), split over the instalments."],
  ["mess", "Mess", "Mess bills from Operations, billed as one-off charges."],
];

// 0863 (owner decision D8): transport and hostel amounts are set in Operations, which passes them to Finance; here the office chooses the
// fee heads they are billed under and sees who carries what. Missed shares are billed from the payer's page.
export default async function Extras() {
  const { db, org, readOnly } = await feeCtx("setup");
  const l = loose(db);
  const today = todayIST();
  const [mapR, headR, exR] = await Promise.all([
    l.from("fee_ops_head").select("kind, head_id").eq("org_id", org.id),
    l.from("fee_head").select("id, name, kind").eq("org_id", org.id).eq("active", true).eq("taxable", false).in("kind", ["fee", "charge"]).order("name"),
    l.from("payer_extra").select("id, payer_id, kind, label, period, amount, from_date, to_date, payer:payer!payer_extra_org_id_payer_id_fkey(name, admission_no)")
      .eq("org_id", org.id).or(`to_date.is.null,to_date.gte.${today}`).order("kind").order("label").limit(500),
  ]);
  const map = new Map(((mapR.data ?? []) as { kind: string; head_id: number }[]).map((m) => [m.kind, m.head_id]));
  const heads = (headR.data ?? []) as { id: number; name: string; kind: string }[];
  const extras = (exR.data ?? []) as Extra[];
  return (
    <div>
      <PageHeader title="Transport and hostel" sub="Amounts come from Operations; Finance bills them" />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        {KINDS.map(([k, label, desc]) => (
          <Section key={k} title={label} desc={desc}>
            <ActionForm action={setOpsHead} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="kind" value={k} />
              <select name="head_id" defaultValue={map.get(k) ?? ""} aria-label={`${label} fee head`} className={`${inputBase} w-auto min-w-48`} disabled={readOnly}>
                <option value="">No head yet</option>
                {heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              {!readOnly && <Submit className={btnGhost} pending="Saving">Save</Submit>}
            </ActionForm>
            {!map.get(k) && <p className="mt-2 text-[13px] text-cx-bad">Choose a head: until then demand runs with {label.toLowerCase()} amounts stop and ask for it.</p>}
          </Section>
        ))}
      </div>
      <div className="mt-4">
        <Section title="Current amounts" desc="Set and changed in Operations. A new route or hostel place ends the old one the day before." flush>
          {extras.length ? (
            <Table head={[{ label: "Payer" }, { label: "What" }, { label: "Amount", right: true }, { label: "From" }, { label: "To" }]}>
              {extras.map((e) => (
                <tr key={e.id}>
                  <td className={td}><Link href={`/fees/payers/${e.payer_id}`} className={linkCls}>{e.payer?.name ?? "Payer"}</Link> <span className="text-cx-faint">{e.payer?.admission_no}</span></td>
                  <td className={td}>{e.kind === "transport" ? "Transport" : "Hostel"}, {e.label}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(e.amount)} {e.period === "monthly" ? "a month" : "a year"}</td>
                  <td className={td}>{fmtDate(e.from_date)}</td><td className={td}>{e.to_date ? fmtDate(e.to_date) : ""}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No transport or hostel amounts have come from Operations yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
