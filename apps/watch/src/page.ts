// The public status page (status.campustwin.org): an overall banner, each service with 90 daily uptime bars and its uptime,
// and past incidents. Public facts only: up or down and when, never error text or server internals.
import { dayLevel, istDay, uptime, HISTORY_DAYS, type Check, type History, type State } from "./logic.ts";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmtDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }) + " IST";
const mins = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

export function renderPage(state: State | null, history: History | null, checks: Check[], now: Date): string {
  const groups: { title: string; names: string[] }[] = [
    { title: "Products", names: ["home", "campustwin", "hrms", "finance", "alumni", "desk", "ops", "placement"] },
    { title: "Platform", names: ["signin", "data", "server"] },
  ];
  const today = istDay(now);
  const dayList: string[] = [];
  for (let i = HISTORY_DAYS - 1; i >= 0; i--) dayList.push(istDay(new Date(now.getTime() - i * 86_400_000)));
  const isDown = (n: string) => { const s = state?.checks[n]; return !!s && !s.ok && s.fails >= 2; };
  const downList = checks.filter((c) => c.public && isDown(c.name));
  const banner = !state
    ? { cls: "none", text: "Checking…" }
    : downList.length === 0
      ? { cls: "up", text: "All Systems Operational" }
      : downList.length <= 2
        ? { cls: "minor", text: `Partial outage: ${downList.map((c) => c.label).join(", ")}` }
        : { cls: "major", text: "Major outage" };

  const row = (c: Check) => {
    const days = history?.days[c.name];
    const up = uptime(days);
    const down = isDown(c.name);
    const bars = dayList.map((d) => {
      const v = days?.[d];
      const lvl = dayLevel(v);
      const tip = lvl === "none" ? "No data" : v!.down === 0 ? "No downtime" : `Down ${mins(v!.down)}`;
      return `<span class="bar ${lvl}" tabindex="0"><span class="tip"><b>${esc(fmtDay(d))}</b>${esc(tip)}</span></span>`;
    }).join("");
    return `<div class="comp"><div class="head"><span class="name">${esc(c.label)}</span>` +
      `<span class="state ${down ? "major" : state?.checks[c.name] ? "up" : "none"}">${down ? "Down" : state?.checks[c.name] ? "Operational" : "Checking"}</span></div>` +
      `<div class="bars">${bars}</div><div class="axis"><span class="dlong">${HISTORY_DAYS} days ago</span><span class="dshort">${HISTORY_DAYS - 30} days ago</span><span class="line"></span>` +
      `<span>${up === null ? "–" : up.toFixed(up === 100 ? 0 : 2) + "% uptime"}</span><span class="line"></span><span>Today</span></div></div>`;
  };
  const sections = groups.map((g) => `<section class="group"><h2>${g.title}</h2>${
    g.names.map((n) => checks.find((c) => c.name === n)).filter((c): c is Check => !!c && c.public).map(row).join("")}</section>`).join("");

  // Past incidents: the last 14 days, newest first, each day listed even when quiet.
  const inc = (history?.incidents ?? []).filter((i) => checks.some((c) => c.name === i.name && c.public));   // internal checks never shown
  const past = [];
  for (let i = 0; i < 14; i++) {
    const d = istDay(new Date(now.getTime() - i * 86_400_000));
    const that = inc.filter((x) => istDay(new Date(x.start)) === d);
    past.push(`<div class="pday"><h3>${esc(fmtDay(d))}</h3>${that.length ? that.map((x) => {
      const end = x.end ? new Date(x.end) : null;
      const dur = Math.max(1, Math.round(((end ?? now).getTime() - Date.parse(x.start)) / 60_000));
      return `<div class="inc ${x.end ? "resolved" : "open"}"><div class="it">${esc(x.label)} ${x.end ? "outage" : "is down"}</div>` +
        `<div class="im">${x.end ? `<b>Resolved</b> · down ${mins(dur)}, from ${esc(fmtTime(x.start))} to ${esc(fmtTime(x.end))}`
          : `<b>Investigating</b> · since ${esc(fmtTime(x.start))} (${mins(dur)})`}</div></div>`;
    }).join("") : `<p class="quiet">No incidents reported${d === today ? " today" : ""}.</p>`}</div>`);
  }

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CampusTwin Status</title><meta name="description" content="Live status and uptime of CampusTwin and Eternity Suite.">
<meta http-equiv="refresh" content="60"><style>
:root{--up:#3ba55c;--minor:#e8a317;--major:#d9534f;--none:#d4d7dc;--ink:#1f2328;--muted:#6b7280;--line:#e6e8eb}
*{box-sizing:border-box}body{margin:0;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:var(--ink);background:#fff}
.wrap{max-width:860px;margin:0 auto;padding:40px 20px 64px}
header{display:flex;align-items:center;justify-content:space-between;margin-bottom:36px}
.brand{font-weight:700;font-size:20px;letter-spacing:-.01em}.brand span{color:var(--muted);font-weight:500}
.sub{color:var(--muted);font-size:13px}
.banner{border-radius:6px;padding:18px 22px;color:#fff;font-weight:600;font-size:18px;margin-bottom:40px}
.banner.up{background:var(--up)}.banner.minor{background:var(--minor)}.banner.major{background:var(--major)}.banner.none{background:#9ca3af}
.group{border:1px solid var(--line);border-radius:6px;margin-bottom:28px}
.group h2{margin:0;padding:14px 22px;font-size:15px;border-bottom:1px solid var(--line);background:#fafbfc;border-radius:6px 6px 0 0}
.comp{padding:18px 22px;border-bottom:1px solid var(--line)}.comp:last-child{border-bottom:0}
.head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px}.name{font-weight:600}
.state{font-size:13px;font-weight:600}.state.up{color:var(--up)}.state.major{color:var(--major)}.state.none{color:var(--muted)}
.bars{display:flex;gap:2px;height:34px}
.bar{flex:1;border-radius:2px;position:relative;cursor:default;outline:none}
.bar.up{background:var(--up)}.bar.minor{background:var(--minor)}.bar.major{background:var(--major)}.bar.none{background:var(--none)}
.bar:hover,.bar:focus{opacity:.75}
.tip{display:none;position:absolute;bottom:42px;left:50%;transform:translateX(-50%);background:#fff;color:var(--ink);border:1px solid var(--line);
box-shadow:0 6px 20px rgba(0,0,0,.12);border-radius:6px;padding:8px 12px;white-space:nowrap;font-size:13px;z-index:5}
.tip b{display:block;margin-bottom:2px}.bar:hover .tip,.bar:focus .tip{display:block}
.bars .bar:nth-child(-n+8) .tip{left:0;transform:none}.bars .bar:nth-last-child(-n+8) .tip{left:auto;right:0;transform:none}
.axis{display:flex;align-items:center;gap:10px;margin-top:8px;color:var(--muted);font-size:12px}.axis .line{flex:1;height:1px;background:var(--line)}
h2.ph{font-size:22px;margin:52px 0 8px}
.pday{border-bottom:1px solid var(--line);padding:18px 0}.pday h3{margin:0 0 8px;font-size:15px}
.quiet{color:var(--muted);margin:0;font-size:14px}
.inc{margin:10px 0}.it{font-weight:600}.inc.open .it{color:var(--major)}.inc.resolved .it{color:var(--minor)}.im{color:var(--muted);font-size:14px}
.dshort{display:none}
footer{margin-top:40px;color:var(--muted);font-size:12px;text-align:center}
@media (max-width:600px){.bars{gap:1px;height:30px}.bars .bar:nth-child(-n+30){display:none}.dlong{display:none}.dshort{display:inline}.banner{font-size:16px}}
</style></head><body><div class="wrap">
<header><div class="brand">CampusTwin <span>Status</span></div><div class="sub">${state ? "Updated " + esc(fmtTime(state.at)) : ""}</div></header>
<div class="banner ${banner.cls}">${esc(banner.text)}</div>
${sections}
<h2 class="ph">Past Incidents</h2>${past.join("")}
<footer>Every service is checked every minute from Cloudflare's network. Times in India Standard Time.</footer>
</div></body></html>`;
}
