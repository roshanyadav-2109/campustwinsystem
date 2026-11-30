// ADMS command results: we send no commands, so there is nothing to record.
export const dynamic = "force-dynamic";
export const POST = () => new Response("OK", { headers: { "Content-Type": "text/plain" } });
export const GET = POST;
