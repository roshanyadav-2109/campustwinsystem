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
  // A Tally file is read inside the database's 8 second limit: about 8,000 vouchers or 5 MB. The size is checked on the bytes
  // received, not on the header the sender chose; the header only lets an obviously large upload be refused early.
  const MAX = 5_000_000;
  const len = Number(req.headers.get("content-length") ?? "0");
  const tooBig = { error: "The file is too large (limit about 5 MB or 8,000 vouchers). Export one financial year, or one quarter, at a time." };
  if (len > MAX * 2) return Response.json(tooBig, { status: 413 });
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX) return Response.json(tooBig, { status: 413 });
  if (!buf.byteLength) return Response.json({ error: "The file is empty." }, { status: 400 });
  const name = (new URL(req.url).searchParams.get("name") ?? "tally.xml").slice(0, 200);
  const xml = decodeTallyBytes(buf);
  const { data, error } = await loose(db).rpc("import_tally_stage", { p_org: org.id, p_xml: xml, p_file: name });
  if (error) return Response.json({ error: friendly(error.message) }, { status: 400 });
  // the file itself is kept, so nothing in it that we do not read is lost
  await loose(db).rpc("kept_open", { p_org: org.id, p_kind: "tally", p_file: name, p_headers: [], p_matching: [], p_batch: data, p_body: xml });
  return Response.json({ batch: data });
}
