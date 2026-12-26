import { headers } from "next/headers";
import { requireItOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "API keys and webhooks" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Accounts", read: "accounts:read"},
  {label: "Customers and vendors", read: "parties:read", write: "parties:write"},
  {label: "Vouchers", read: "vouchers:read", write: "vouchers:write"},
  {label: "Invoices", read: "invoices:read", write: "invoices:write"},
  {label: "Fee receipts", read: "fees:read", write: "receipts:write"},
  {label: "Reports", read: "reports:read"},
  {label: "Bank", read: "bank:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["accounts:read","parties:read","vouchers:read","invoices:read","fees:read","reports:read","bank:read"]},
  {name: "Accounting sync", about: "Vouchers and parties read and write, accounts read", scopes: ["accounts:read","parties:read","parties:write","vouchers:read","vouchers:write"]},
  {name: "Fee receipts", about: "Fee records, draft receipts, parties read", scopes: ["fees:read","receipts:write","parties:read"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "finance.campustwin.org";
  return `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
}

// API tokens, request log and webhooks for the institution's own software. The database says who may read it.
export default async function Developer() {
  const ctx = await requireItOrHead();
  const { data: lists, error } = await loose(ctx.db).rpc("api_console", { p_org: ctx.org.id });
  const data = { keys: [], requests: [], hooks: [], deliveries: [], ...((lists ?? {}) as Partial<ConsoleData>) };
  // eslint-disable-next-line react-hooks/purity -- whether a token has run out is read as the page is drawn
  const now = Date.now();
  const product: Product = {
    name: "Finance", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: true, default: 300 }, sweep: true,
    links: [{"href":"/settings/developer/docs","label":"API guide and TallyPrime helper"}],
  };
  if (error) return <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p>;
  return <DeveloperConsole product={product} data={data} now={now} />;
}
