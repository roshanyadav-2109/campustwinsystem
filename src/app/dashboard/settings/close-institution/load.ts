import "server-only";
import { getExportTables, type ClosureMine, type ExportTable } from "./actions";

// the export tables of every closure that is still closed (not yet archived)
export async function exportsOf(mine: ClosureMine[]): Promise<Record<number, ExportTable[]>> {
  const open = mine.flatMap((a) => a.closures).filter((c) => c.status === "closed");
  const lists = await Promise.all(open.map((c) => getExportTables(c.id)));
  return Object.fromEntries(open.map((c, i) => [c.id, lists[i]]));
}
