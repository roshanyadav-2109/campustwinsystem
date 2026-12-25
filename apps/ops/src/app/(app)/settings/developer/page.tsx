import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "Developer" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Hostels", read: "hostels:read"},
  {label: "Mess", read: "mess:read"},
  {label: "Transport", read: "transport:read"},
  {label: "Library", read: "library:read", write: "library:write"},
  {label: "Gate and visitors", read: "visitors:read", write: "visitors:write"},
  {label: "Stores", read: "stores:read"},
  {label: "Facilities", read: "facilities:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["hostels:read","mess:read","transport:read","library:read","visitors:read","stores:read","facilities:read"]},
  {name: "Gate tablet", about: "Sign visitors in and out only", scopes: ["visitors:write"]},
  {name: "Library desk", about: "Catalogue and loans read, lend and take back", scopes: ["library:read","library:write"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "ops.campustwin.org";
  return `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
}

// API tokens, request log and webhooks for the institution's own software. The database says who may read it.
export default async function Developer() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const { data: lists, error } = await loose(ctx.db).rpc("ops_api_console");
  const data = { keys: [], requests: [], hooks: [], deliveries: [], ...((lists ?? {}) as Partial<ConsoleData>) };
  // eslint-disable-next-line react-hooks/purity -- whether a token has run out is read as the page is drawn
  const now = Date.now();
  const product: Product = {
    name: "Operations", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: true, default: 300 }, sweep: false,
  };
  if (error) return <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p>;
  return <DeveloperConsole product={product} data={data} now={now} />;
}
