import { headers } from "next/headers";
import { requireItOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { DeveloperConsole, type ConsoleData, type Product } from "./console";

export const metadata = { title: "API keys and webhooks" };
export const dynamic = "force-dynamic";

const FEATURES: Product["features"] = [
  {label: "Employees", read: "employees:read", write: "employees:write"},
  {label: "Attendance", read: "attendance:read", write: "attendance:write"},
  {label: "Leave", read: "leave:read", write: "leave:write"},
  {label: "Payroll", read: "payroll:read"},
  {label: "Departments", read: "departments:read"},
  {label: "Holidays", read: "holidays:read"},
];
const TEMPLATES: Product["templates"] = [
  {name: "Read all", about: "Read on every feature", scopes: ["employees:read","attendance:read","leave:read","payroll:read","departments:read","holidays:read"]},
  {name: "Attendance device", about: "Send punches only", scopes: ["attendance:write"]},
  {name: "Payroll export", about: "Payroll and employees read", scopes: ["payroll:read","employees:read"]},
];

async function origin() {
  const host = (await headers()).get("host") ?? "hr.campustwin.org";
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
    name: "HR", features: FEATURES, templates: TEMPLATES, events: EVENTS, endpoints: ENDPOINTS,
    origin: await origin(), rate: { editable: false, default: 300 }, sweep: true,
    links: [{"href":"/settings/developer/docs","label":"API guide"}],
    locked: ctx.canSeePay ? {} : { "payroll:read": "Only an HR Head, Payroll or Accounts can give payroll access." },
  };
  if (error) return <p role="alert" className="text-[13.5px] text-cx-bad">You cannot manage API tokens here, or they could not be loaded.</p>;
  return <DeveloperConsole product={product} data={data} now={now} />;
}
