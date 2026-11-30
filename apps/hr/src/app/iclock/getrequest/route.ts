import { admsGet } from "@/lib/punch-ingest";

// ADMS heartbeat: the machine asks for commands every few seconds; we have none, so it only marks the machine seen.
export const dynamic = "force-dynamic";
export const GET = (r: Request) => admsGet(r, null, true);
