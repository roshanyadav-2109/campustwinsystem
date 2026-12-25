import { headers } from "next/headers";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "Developer" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Leads", read: "leads:read", write: "leads:write"},
  {label: "Applications", read: "applications:read"},
  {label: "Follow-up tasks", read: "tasks:read", write: "tasks:write"},
  {label: "Sources and programmes", read: "sources:read"},
  {label: "Counsellors", read: "counsellors:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["leads:read","applications:read","tasks:read","sources:read","counsellors:read"]},
  {name: "Website lead form", about: "Add and update leads only, nothing can be read", scopes: ["leads:write"]},
  {name: "CRM sync", about: "Leads and tasks read and write, sources read", scopes: ["leads:read","leads:write","tasks:read","tasks:write","sources:read"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "admissions.campustwin.org";
  return `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
}

// API tokens, request log and webhooks for the institution's own software. The database says who may read it.
export default async function Developer() {
  const ctx = await requireHead();
  const { data: lists, error } = await loose(ctx.db).rpc("api_console", { p_org: ctx.org.id });
  const data = { keys: [], requests: [], hooks: [], deliveries: [], ...((lists ?? {}) as Partial<ConsoleData>) };
  // eslint-disable-next-line react-hooks/purity -- whether a token has run out is read as the page is drawn
  const now = Date.now();
  const product: Product = {
    name: "Admissions", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: true, default: 300 }, sweep: true,
  };
  if (error) return <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p>;
  return <DeveloperConsole product={product} data={data} now={now} />;
}
