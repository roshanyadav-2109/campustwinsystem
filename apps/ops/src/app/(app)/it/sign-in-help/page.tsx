import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { serviceClient } from "@/lib/service";
import { PageHeader, Section, Table, td, Empty } from "@/components/ui";
import { HelpRow } from "./help-row";

export const metadata = { title: "Sign-in help" };
export const dynamic = "force-dynamic";

const roleName = (r: string) => r.replace(/^unit /, "Unit ").replace(/_/g, " ").replace(/^ops head$/, "Operations Head");
type Login = { user_id: string; email: string; name: string; roles: string[]; last_sign_in: string | null; protected: boolean };
type State = { user_id: string; has_password: boolean; totp: number; passkeys: number; via_provider: boolean };

const when = (ts: string | null) => (ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Never");

// The organisation's logins, for the IT coordinator and the main admin (public.ops_it_logins decides): people with a head role or a unit role here. Names and emails only.
export default async function SignInHelp() {
  const ctx = await getOpsCtx();
  if (!ctx.it) redirect("/home");
  const { data } = await loose(ctx.db).rpc("ops_it_logins");
  const res = (data ?? {}) as { ok?: boolean; error?: string; rows?: Login[] };
  const rows = res.rows ?? [];
  const ids = rows.map((r) => r.user_id);
  const { data: st } = ids.length ? await serviceClient("core").rpc("app_person_state", { p_users: ids }) : { data: [] };
  const state = new Map(((st ?? []) as State[]).map((x) => [x.user_id, x]));
  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Sign-in help" sub="Set-password links, 2-step resets and devices. The head, the main admin, owner logins and other IT coordinators are helped by the main admin." />
      <Section flush>
        {res.error ? <Empty>{res.error}</Empty> : rows.length ? (
          <Table head={[{ label: "Person" }, { label: "Roles" }, { label: "Last sign-in" }, { label: "Help" }]}>
            {rows.map((r) => {
              const s = state.get(r.user_id);
              return (
                <tr key={r.user_id}>
                  <td className={td}><span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.email}</span></td>
                  <td className={td}>{r.roles.length ? r.roles.map(roleName).join(", ") : "No role"}</td>
                  <td className={td}>{when(r.last_sign_in)}</td>
                  <td className={td}>
                    {r.user_id === ctx.userId ? <span className="text-[12.5px] text-cx-muted">You</span>
                      : r.protected ? <span className="text-[12.5px] text-cx-muted">Helped by the main admin</span>
                      : s ? (
                        <>
                          <p className="text-[12px] text-cx-faint">{s.via_provider ? "Google or Microsoft" : s.has_password ? "Has a password" : "No password yet"} · {s.totp + s.passkeys > 0 ? "2-step set up" : "no 2-step"}</p>
                          <HelpRow user={r.user_id} hasPassword={s.has_password} steps={s.totp + s.passkeys} viaProvider={s.via_provider} />
                        </>
                      ) : null}
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No logins yet.</Empty>}
      </Section>
    </div>
  );
}
