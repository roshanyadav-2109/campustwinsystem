import Link from "next/link";
import { requireIt } from "@/lib/context";
import { loose } from "@/lib/loose";
import { coreService, adminAuth } from "@/lib/auth/service";
import { roleLabel } from "@/lib/roles";
import { fmtWhen } from "@/lib/format";
import { whenIn, placeOf, type Device } from "@/lib/device-server";
import { PageHeader, Section, Empty, Table, td, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { HelpButtons } from "./help-buttons";
import { signOutPersonDevice } from "./actions";

export const metadata = { title: "Sign-in help" };
export const dynamic = "force-dynamic";

type Person = { id: string; name: string; email: string; roles: string[]; last: string | null; hasPassword: boolean; steps: number; viaProvider: boolean; may: boolean; why: string | null };

// The organisation's logins (names and emails only) and sign-in help for each: a set-password link for someone with no
// password yet, a 2-step reset, and their devices. The head, the main admin, owner logins and other IT coordinators are
// helped by the main admin (public.it_may_help says so per person).
export default async function SignInHelp({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const ctx = await requireIt();
  const { who } = await searchParams;
  const svc = coreService();
  const [{ data: mem }, { data: grants }] = await Promise.all([
    svc.from("membership").select("user_id, role, status").eq("org_id", ctx.org.id).neq("status", "removed").limit(300),
    loose(ctx.db).rpc("list_roles", { p_org: ctx.org.id }),
  ]);
  const roles = new Map<string, string[]>();
  for (const m of (mem ?? []) as { user_id: string; role: string }[]) roles.set(m.user_id, m.role === "owner" || m.role === "admin" ? [m.role === "owner" ? "owner" : "desk_admin"] : []);
  for (const g of (grants ?? []) as { user_id: string; role: string }[]) roles.set(g.user_id, [...new Set([...(roles.get(g.user_id) ?? []), g.role])]);
  const ids = [...roles.keys()].slice(0, 300);
  const [{ data: st }, users, mays] = await Promise.all([
    ids.length ? svc.rpc("app_person_state", { p_users: ids }) : Promise.resolve({ data: [] }),
    Promise.all(ids.map((id) => adminAuth().getUserById(id).then((r) => r.data.user, () => null))),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Promise.all(ids.map((id) => (ctx.db as any).schema("public").rpc("it_may_help", { p_org: ctx.org.id, p_user: id }).then((r: { data: { ok?: boolean; error?: string } | null }) => r.data, () => null))),
  ]);
  const state = new Map(((st ?? []) as { user_id: string; has_password: boolean; totp: number; passkeys: number; via_provider: boolean }[]).map((x) => [x.user_id, x]));
  const people: Person[] = ids.map((id, i) => {
    const u = users[i], s = state.get(id), m = mays[i];
    return {
      id, name: (u?.user_metadata?.full_name as string | undefined)?.trim() || u?.email || "Unknown", email: u?.email ?? "",
      roles: roles.get(id) ?? [], last: u?.last_sign_in_at ?? null,
      hasPassword: !!s?.has_password, steps: (s?.totp ?? 0) + (s?.passkeys ?? 0), viaProvider: !!s?.via_provider, may: !!m?.ok, why: m?.error ?? null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const chosen = who ? people.find((p) => p.id === who && p.may) : undefined;
  const devices: Device[] = chosen ? (((await svc.rpc("device_list", { p_user: chosen.id, p_this: "" })).data ?? []) as Device[]) : [];

  return (
    <div className="space-y-4">
      <PageHeader title="Sign-in help" sub="Nothing is emailed. Give the person the link yourself." back={ctx.itOnly ? undefined : { href: "/settings", label: "Settings" }} />
      {chosen && (
        <Section title={`Devices of ${chosen.name}`} right={<Link href="/it/sign-in-help" className={linkCls}>Close</Link>} flush>
          {devices.length ? (
            <ul className="divide-y divide-cx-line">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-cx-text">{d.name ?? "Not named"}</p>
                    <p className="text-[13px] text-cx-muted">{[d.browser, d.os].filter(Boolean).join(" on ")}{d.ip ? `, IP ${d.ip}` : ""}{placeOf(d) ? `, ${placeOf(d)}` : ""}</p>
                    <p className="text-[12.5px] text-cx-faint">Last seen {whenIn(d.last_seen)}{d.signed_in > 0 ? ", signed in" : ""}</p>
                  </div>
                  {d.signed_in > 0 && (
                    <ActionForm action={signOutPersonDevice}>
                      <input type="hidden" name="user_id" value={chosen.id} />
                      <input type="hidden" name="device" value={d.id} />
                      <Submit className={btnGhost} pending="Signing out">Sign out</Submit>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>No devices recorded.</Empty>}
        </Section>
      )}
      <Section flush>
        {people.length ? (
          <Table head={[{ label: "Person" }, { label: "Roles" }, { label: "Last sign-in" }, { label: "Help" }]}>
            {people.map((p) => (
              <tr key={p.id}>
                <td className={td}><span className="text-cx-text">{p.name}</span><span className="block text-[12.5px] text-cx-muted">{p.email}</span></td>
                <td className={td}>{p.roles.length ? p.roles.map(roleLabel).join(", ") : "No Desk role"}</td>
                <td className={td}>{p.last ? fmtWhen(p.last) : "Never"}</td>
                <td className={td}>
                  {!p.may ? <span className="text-[12.5px] text-cx-muted">{p.id === ctx.userId ? "You: use My devices" : "Helped by the main admin"}</span>
                    : p.viaProvider && !p.hasPassword ? (
                      <span className="text-[12.5px] text-cx-muted">Signs in with Google or Microsoft. <Link href={`/it/sign-in-help?who=${p.id}`} className={linkCls}>Devices</Link></span>
                    ) : (
                      <div className="space-y-0.5">
                        <p className="text-[12px] text-cx-faint">{p.hasPassword ? "Has a password" : "No password yet"}, {p.steps > 0 ? "2-step set up" : "no 2-step yet"}</p>
                        <HelpButtons userId={p.id} hasPassword={p.hasPassword} steps={p.steps} />
                        <Link href={`/it/sign-in-help?who=${p.id}`} className={`${linkCls} text-[13px]`}>Devices</Link>
                      </div>
                    )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No logins yet.</Empty>}
      </Section>
    </div>
  );
}
