import { admsGet, admsPost } from "@/lib/punch-ingest";

// ZKTeco ADMS "push": the machine's Server Address points at this site. Handshake (GET) and punches (POST ATTLOG).
export const dynamic = "force-dynamic";
export const GET = (r: Request) => admsGet(r, null, false);
export const POST = (r: Request) => admsPost(r, null);
