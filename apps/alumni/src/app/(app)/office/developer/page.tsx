import { headers } from "next/headers";
import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { PageHeader } from "@/components/ui";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "Developer" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Members", read: "members:read"},
  {label: "Events", read: "events:read"},
  {label: "Giving totals", read: "giving:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["members:read","events:read","giving:read"]},
  {name: "Website", about: "Members and events read", scopes: ["members:read","events:read"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "alumni.campustwin.org";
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
    name: "Alumni", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: true, default: 300 }, sweep: true,
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Developer" />
      {error ? <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p> : <DeveloperConsole product={product} data={data} now={now} />}
    </div>
  );
}
