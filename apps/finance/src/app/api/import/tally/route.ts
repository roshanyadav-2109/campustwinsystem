import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { decodeTallyBytes } from "@/lib/tally/decode";

// POST the Tally XML file as the request body (?name=file.xml). The Worker only decodes the bytes (Tally often writes UTF-16)
// and hands the text to the database, which reads it. Result: { batch } or { error }.
export async function POST(req: Request) {
  const { db, org, canWrite, readOnly } = await getCtx();
  if (readOnly) return Response.json({ error: "The plan has ended; the books are read only." }, { status: 403 });
  if (!canWrite) return Response.json({ error: "You have view-only access." }, { status: 403 });
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > 40_000_000) return Response.json({ error: "The file is too large. Export one financial year at a time." }, { status: 413 });
  const buf = await req.arrayBuffer();
  if (!buf.byteLength) return Response.json({ error: "The file is empty." }, { status: 400 });
  const name = (new URL(req.url).searchParams.get("name") ?? "tally.xml").slice(0, 200);
  const { data, error } = await loose(db).rpc("import_tally_stage", { p_org: org.id, p_xml: decodeTallyBytes(buf), p_file: name });
  if (error) return Response.json({ error: friendly(error.message) }, { status: 400 });
  return Response.json({ batch: data });
}
