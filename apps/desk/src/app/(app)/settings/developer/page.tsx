import { headers } from "next/headers";
import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/webhooks";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "Connect other software" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Requests", read: "tickets:read", write: "tickets:write"},
  {label: "Who asked", read: "requesters:read"},
  {label: "Help articles", read: "articles:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["tickets:read","requesters:read","articles:read"]},
  {name: "Website form", about: "Requests read and write", scopes: ["tickets:read","tickets:write"]},
  {name: "Help articles page", about: "Help articles read", scopes: ["articles:read"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "desk.campustwin.org";
  return `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
}

// API tokens, request log and webhooks for the institution's own software. The database says who may read it.
export default async function Developer() {
  const ctx = await requireConfig();
  const { data: lists, error } = await loose(ctx.db).rpc("api_console", { p_org: ctx.org.id });
  const data = { keys: [], requests: [], hooks: [], deliveries: [], ...((lists ?? {}) as Partial<ConsoleData>) };
  // eslint-disable-next-line react-hooks/purity -- whether a token has run out is read as the page is drawn
  const now = Date.now();
  const product: Product = {
    name: "Desk", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: true, default: 300 }, sweep: true,
    links: [{"href":"/settings/developer/docs","label":"API guide"},{"href":"/settings/developer/requester","label":"Requests from your own app"}],
  };
  if (error) return <p role="alert" className="text-[13.5px] text-cx-bad">API tokens could not be loaded, or you are not allowed to manage them.</p>;
  return <DeveloperConsole product={product} data={data} now={now} />;
}
