/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from "next/navigation";
import { purCtx } from "@/lib/purchase/data";
import { PageHeader, Section } from "@/components/ui";
import { RequestForm } from "@/lib/purchase/forms";
import { newRequest } from "@/lib/purchase/request-init";

export const metadata = { title: "New purchase request" };

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const sp = await searchParams;
  const { ldb, access, levels, canWrite } = await purCtx();
  if (!canWrite || !access.staff) redirect("/inventory/requests");
  const [st, dp, it] = await Promise.all([ldb.rpc("pur_my_stores"), ldb.from("department").select("id, name").order("name").limit(500), ldb.rpc("pur_item_list")]);
  const word = levels.edition === "school" ? "Section, subject or office" : "Department";
  return (
    <>
      <PageHeader title="New purchase request" sub="Choose the items, say what they are for. The estimate decides who approves." />
      <Section>
        <RequestForm init={newRequest(sp.u && (st.data ?? []).some((s: any) => String(s.id) === sp.u) ? sp.u : "")} stores={(st.data ?? []).map((s: any) => ({ id: Number(s.id), name: s.name }))}
          departments={(dp.data ?? []).map((d: any) => ({ id: Number(d.id), name: d.name }))}
          items={(it.data ?? []).map((i: any) => ({ id: Number(i.id), store_unit_id: i.store_unit_id == null ? null : Number(i.store_unit_id), name: i.name, unit: i.unit, category: i.category }))} sectionWord={word} />
      </Section>
    </>
  );
}
