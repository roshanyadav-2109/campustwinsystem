/* eslint-disable @typescript-eslint/no-explicit-any */
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty } from "@/components/ui";
import { TabletsManager } from "./tablets-manager";

export const metadata = { title: "Tablets" };

const KIND_OF: Record<string, string[]> = { gate: ["gate"], mess: ["mess"], hostel_desk: ["hostel", "block"], transport: ["route_group"] };

// Gate, mess, hostel desk and bus tablets, and the staff who sign in on them with a photo and 4 numbers (0986).
export default async function Tablets() {
  const ctx = await getOpsCtx();
  if (!ctx.admin && !ctx.writeAreas.length) redirect("/home");
  const l = loose(ctx.db);
  const [{ data: list }, { data: people }] = await Promise.all([l.rpc("ops_device_list"), l.rpc("ops_device_staff_list")]);
  if (list?.error) return (<><PageHeader title="Tablets" /><Section><Empty>{String(list.error)}</Empty></Section></>);
  const units = ctx.units.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, kind: u.kind }));
  return (
    <>
      <PageHeader title="Tablets" sub="For staff without email: guards, mess counter, hostel desk, bus conductors." />
      <TabletsManager devices={(list?.rows ?? []) as any[]} people={(people?.rows ?? []) as any[]} units={units} kindUnits={KIND_OF} pinRequired={list?.pin_required !== false} canSetting={ctx.admin} />
    </>
  );
}
