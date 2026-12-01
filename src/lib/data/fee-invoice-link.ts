// Fee invoices live in the `fees` schema (0535), so a table in another schema cannot embed them
// (`invoice:invoice_id(...)`): PostgREST only follows links inside one schema. Read the rows with
// `invoice_id`, then attach the invoices with this second query.
type Db = { schema: (s: never) => { from: (t: never) => { select: (c: string) => { in: (col: string, v: number[]) => PromiseLike<{ data: unknown }> } } } };

export async function attachInvoices<R extends { invoice_id?: number | null }, I = Record<string, unknown>>(
  db: unknown, rows: R[], cols: string,
): Promise<(R & { invoice: I | null })[]> {
  const ids = [...new Set(rows.map((r) => r.invoice_id).filter((x): x is number => x != null))];
  const { data } = ids.length
    ? await (db as Db).schema("fees" as never).from("fee_invoice" as never).select(`id, ${cols}`).in("id", ids)
    : { data: [] };
  const byId = new Map(((data ?? []) as (I & { id: number })[]).map((i) => [i.id, i]));
  return rows.map((r) => ({ ...r, invoice: (r.invoice_id != null ? byId.get(r.invoice_id) : undefined) ?? null }));
}
