import type { TalkEntry } from "./entry";

// Signed in, but not a member of this TALK (another institution, a parent, office staff, or TALK is off for them).
export function NotMember({ entry }: { entry: TalkEntry }) {
  return (
    <div className="tk">
      <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "24px 20px" }}>
        <div style={{ width: "min(400px,100%)" }} className="in">
          <span className="mark" style={{ width: 40, height: 40, fontSize: 17, borderRadius: 4 }}>T</span>
          <h1 style={{ fontSize: 28, letterSpacing: "-.02em", margin: "20px 0 4px", fontWeight: 700 }}>{entry.reason ?? `You’re not a member of ${entry.name}.`}</h1>
          <p className="sec" style={{ margin: "0 0 24px", fontSize: 15 }}>{entry.name} is for the students and staff of its institution. Sign in with the account your institution has on record for you.</p>
          <a className="btn" style={{ height: 44, width: "100%" }} href="/auth/signout">Sign in with another account</a>
        </div>
      </div>
    </div>
  );
}
