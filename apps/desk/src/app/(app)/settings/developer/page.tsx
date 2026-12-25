import { headers } from "next/headers";
import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/webhooks";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "Developer" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Tickets", read: "tickets:read", write: "tickets:write"},
  {label: "Requester details", read: "requesters:read"},
  {label: "Knowledge base", read: "articles:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["tickets:read","requesters:read","articles:read"]},
  {name: "Website form", about: "Tickets read and write", scopes: ["tickets:read","tickets:write"]},
  {name: "Help centre", about: "Knowledge base read", scopes: ["articles:read"]},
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
    links: [{"href":"/settings/developer/docs","label":"API guide"},{"href":"/settings/developer/requester","label":"Requester API"}],
  };
  if (error) return <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p>;
  return <DeveloperConsole product={product} data={data} now={now} />;
}
