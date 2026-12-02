"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import type { ActionResult } from "@/components/action-form";

// Package E: news, surveys, newsletter, messages, moderation, reports, privacy, elections, committee, engagement.
// Every action runs with the signed-in person's own session: the database functions decide what is allowed; these checks only give clearer
// messages. Actions never call redirect() (it hangs on Workers); they return { go } and the browser navigates.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return s && /^-?\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const iso = (s: string) => (s ? new Date(s.length === 16 ? s + ":00+05:30" : s).toISOString() : null);

async function rpc(fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc(fn, args);
  return error ? { error: friendly(error.message) } : done(ok, go);
}

// ------------------------------------------------------------ news
export async function postNews(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isStaff } = await getCtx();
  if (!isStaff) return { error: "Only the alumni office can post." };
  const title = str(f, "title"), body = str(f, "body");
  if (!title || !body) return { error: "Add a headline and the text." };
  const audience = str(f, "audience") || "all";
  const row: Record<string, unknown> = {
    org_id: org.id, title, body, kind: str(f, "kind") || "news", audience, pinned: f.get("pinned") === "on",
    status: f.get("draft") === "on" ? "draft" : "published", scheduled_at: iso(str(f, "scheduled_at")),
  };
  if (audience === "chapter") row.chapter_id = num(f, "chapter_id");
  if (audience === "batch") row.batch_year = num(f, "batch_year");
  if (audience === "programme") row.programme = str(f, "programme") || null;
  const { error } = await loose(db).from("post").insert(row);
  return error ? { error: friendly(error.message) } : done("Posted.");
}

export async function submitAchievement(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("achievement_submit", { p_org: org.id, p_title: str(f, "title"), p_body: str(f, "body"), p_proof: str(f, "proof") || null }, "Sent to the alumni office for approval.");
}

export async function moderatePost(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("post_moderate", { p_org: org.id, p_post: num(f, "id"), p_action: str(f, "action"), p_reason: str(f, "reason") || null }, "Done.");
}

// ------------------------------------------------------------ notifications
export async function readNotifications(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("notification_read", { p_org: org.id, p_id: num(f, "id") }, "Marked as read.");
}

// ------------------------------------------------------------ newsletter
export async function saveNewsletter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const items: unknown[] = [];
  for (const v of f.getAll("item")) { try { items.push(JSON.parse(String(v))); } catch { /* ignore a bad value */ } }
  const { data, error } = await loose(db).rpc("newsletter_save", { p_org: org.id, p_id: num(f, "id"), p_subject: str(f, "subject"), p_intro: str(f, "intro"), p_items: items });
  if (error) return { error: friendly(error.message) };
  if (f.get("publish") === "on") {
    const r = await loose(db).rpc("newsletter_publish", { p_org: org.id, p_id: data });
    if (r.error) return { error: friendly(r.error.message) };
    return done("Published in the newsletter archive and every alumnus's notifications.", "/office/newsletter");
  }
  return done("Saved as a draft.", `/office/newsletter?edit=${data}`);
}
export async function publishNewsletter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("newsletter_publish", { p_org: org.id, p_id: num(f, "id") }, "Published.");
}

// ------------------------------------------------------------ surveys
export async function saveSurvey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  const { data, error } = await loose(db).rpc("survey_save", {
    p_org: org.id, p_id: id, p_title: str(f, "title"), p_kind: str(f, "kind") || "custom", p_desc: str(f, "description"), p_audience: str(f, "audience") || "all",
    p_batch: num(f, "batch_year"), p_chapter: num(f, "chapter_id"), p_anonymous: f.get("anonymous") === "on", p_opens: iso(str(f, "opens_at")), p_closes: iso(str(f, "closes_at")),
  });
  return error ? { error: friendly(error.message) } : done("Saved.", `/office/surveys/${data}`);
}
export async function surveyFromTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("survey_from_template", { p_org: org.id, p_template: str(f, "template") });
  return error ? { error: friendly(error.message) } : done("Template added as a draft. Check the wording, then open it.", `/office/surveys/${data}`);
}
export async function copySurvey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("survey_copy", { p_org: org.id, p_id: num(f, "id") });
  return error ? { error: friendly(error.message) } : done("Copied as a draft with all its questions. Set the dates, then open it.", `/office/surveys/${data}`);
}
export async function saveQuestion(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const type = str(f, "type");
  const options = str(f, "options").split("\n").map((s) => s.trim()).filter(Boolean);
  return rpc("survey_question_save", {
    p_org: org.id, p_survey: num(f, "survey"), p_id: num(f, "id"), p_pos: null, p_type: type, p_text: str(f, "text"),
    p_options: type === "choice" || type === "multi" ? options : null, p_required: f.get("required") === "on",
  }, "Question saved.");
}
export async function deleteQuestion(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("survey_question_delete", { p_org: org.id, p_survey: num(f, "survey"), p_id: num(f, "id") }, "Removed.");
}
export async function setSurveyOpen(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const close = str(f, "do") === "close";
  return rpc("survey_publish", { p_org: org.id, p_id: num(f, "id"), p_close: close }, close ? "Survey closed." : "Survey is open and alumni have been notified.");
}
export async function respondSurvey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  const answers: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) {
    if (typeof v !== "string") continue;
    const q = /^q_(\d+)$/.exec(k);
    if (q && v.trim()) answers[q[1]] = v.trim();
    const m = /^m_(\d+)$/.exec(k);
    if (m) { const list = (answers[m[1]] as string[] | undefined) ?? []; list.push(v); answers[m[1]] = list; }
  }
  const { error } = await loose(db).rpc("survey_respond", { p_org: org.id, p_id: id, p_answers: answers });
  return error ? { error: friendly(error.message) } : done("Thank you. Your answers were saved.", "/surveys");
}

// ------------------------------------------------------------ messages
export async function startChat(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("chat_start", { p_org: org.id, p_with: num(f, "member") });
  return error ? { error: friendly(error.message) } : { ok: undefined, go: `/messages/${data}` };
}
export async function openChapterChat(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("chat_open_chapter", { p_org: org.id, p_chapter: num(f, "chapter") });
  return error ? { error: friendly(error.message) } : { go: `/messages/${data}` };
}
export async function sendMessage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("chat_send", { p_org: org.id, p_thread: num(f, "thread"), p_body: str(f, "body") });
  return error ? { error: friendly(error.message) } : { ok: undefined };
}
export async function reportMessage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("chat_report", { p_org: org.id, p_message: num(f, "message"), p_reason: str(f, "reason") }, "Reported to the alumni office. They will see only that message.");
}
export async function blockMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const block = str(f, "do") !== "unblock";
  return rpc("chat_block_set", { p_org: org.id, p_member: num(f, "member"), p_block: block }, block ? "Blocked." : "Unblocked.", block ? "/messages" : undefined);
}
export async function setMessagesOn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("chat_pref_set", { p_org: org.id, p_on: f.get("on") === "on" }, "Saved.");
}

// ------------------------------------------------------------ moderation
export async function moderateItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const kind = str(f, "kind"), id = num(f, "id"), ref = num(f, "ref"), decision = str(f, "decision"), reason = str(f, "reason") || null;
  const approve = decision === "approve";
  if (!approve && !reason && kind !== "chat_report" && decision !== "dismiss") return { error: "Give a short reason." };
  switch (kind) {
    case "job": return rpc("job_moderate", { p_job: id, p_approve: approve, p_reason: reason }, "Done.");
    case "achievement": return rpc("post_moderate", { p_org: org.id, p_post: id, p_action: approve ? "approve" : "reject", p_reason: reason }, "Done.");
    case "group_post": return rpc("group_post_action", { p_post: id, p_action: approve ? "restore" : "hide", p_reason: reason }, "Done.");
    case "group_report": return rpc("group_post_action", { p_post: ref ?? id, p_action: approve ? "restore" : "hide", p_reason: reason }, "Done.");
    case "photo": return rpc("event_photo_action", { p_id: id, p_action: approve ? "approve" : "reject", p_reason: reason }, "Done.");
    case "business": return rpc("business_moderate", { p_kind: "business", p_id: id, p_approve: approve, p_reason: reason }, "Done.");
    case "yearbook": return rpc("yearbook_entry_action", { p_id: id, p_action: approve ? "approve" : "reject", p_reason: reason }, "Done.");
    case "chat_report": return rpc("chat_report_action", { p_org: org.id, p_report: id, p_action: decision, p_reason: reason }, "Done.");
  }
  return { error: "Unknown item." };
}
export async function sanctionMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("sanction_set", { p_org: org.id, p_member: num(f, "member"), p_kind: str(f, "kind"), p_reason: str(f, "reason"), p_days: num(f, "days") }, "Done.");
}
export async function liftSanction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("sanction_lift", { p_org: org.id, p_id: num(f, "id") }, "Lifted.");
}

// ------------------------------------------------------------ reports: association, contributions, bands
export async function saveAssociation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("association_save", { p_org: org.id, p_name: str(f, "name"), p_reg_no: str(f, "reg_no"), p_reg_year: num(f, "reg_year"), p_act: str(f, "act"),
    p_on: str(f, "registered_on") || null, p_address: str(f, "address"), p_note: str(f, "note") }, "Association details saved.");
}
export async function addContribution(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const amount = Number(str(f, "amount"));
  if (!(amount >= 0)) return { error: "Enter the amount in rupees." };
  const { error } = await loose(db).from("contribution").insert({ org_id: org.id, kind: str(f, "kind") || "cash", description: str(f, "description"), amount, fy: num(f, "fy"), proof_url: str(f, "proof_url") || null });
  return error ? { error: friendly(error.message) } : done("Added.");
}
export async function deleteContribution(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("contribution").delete().eq("org_id", org.id).eq("id", num(f, "id") ?? -1);
  return error ? { error: friendly(error.message) } : done("Removed.");
}
export async function addDefaultBands(): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("naac_bands_defaults", { p_org: org.id }, "Common bands added. They are marked unverified until you confirm them.");
}
export async function saveBand(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const hi = str(f, "hi");
  return rpc("naac_band_save", { p_org: org.id, p_id: num(f, "id"), p_label: str(f, "label"), p_lo: Number(str(f, "lo")), p_hi: hi ? Number(hi) : null, p_from: str(f, "from") || null, p_verified: f.get("verified") === "on" }, "Band saved.");
}
export async function deleteBand(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("naac_band_delete", { p_org: org.id, p_id: num(f, "id") }, "Removed.");
}

// ------------------------------------------------------------ privacy
export async function setConsent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("consent_set", { p_org: org.id, p_purpose: str(f, "purpose"), p_granted: str(f, "granted") === "yes" }, "Saved.");
}
export async function requestData(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("data_request_create", { p_org: org.id, p_kind: str(f, "kind"), p_reason: str(f, "reason") || null }, "Your request was sent to the alumni office.");
}
export async function decideData(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("data_request_decide", { p_org: org.id, p_id: num(f, "id"), p_approve: str(f, "decision") === "approve", p_note: str(f, "note") || null }, "Done.");
}
export async function savePrivacy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("privacy_save", { p_org: org.id, p_notice: str(f, "notice"), p_breach: str(f, "breach"), p_retention: num(f, "retention") ?? 84, p_bump: f.get("bump") === "on" }, "Privacy settings saved.");
}

// ------------------------------------------------------------ developer (API keys, webhooks)
export async function createApiKey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const exp = str(f, "expires");
  const { data, error } = await loose(db).rpc("api_key_create", {
    p_org: org.id, p_name: str(f, "name"), p_scopes: f.getAll("scope").map(String), p_ip_allow: str(f, "ip").split(/[\s,]+/).filter(Boolean),
    p_expires: exp ? new Date(exp + "T23:59:59+05:30").toISOString() : null, p_rate: num(f, "rate") ?? 300,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/developer");
  return { ok: "Key created. Copy it now; it is shown once.", go: `/office/developer?r=${Date.now()}#key=${encodeURIComponent((data as { key: string }).key)}` };
}
export async function revokeApiKey(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("api_key_revoke", { p_org: org.id, p_id: num(f, "id") }, "Key revoked.");
}
export async function addWebhook(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("webhook_endpoint_add", { p_org: org.id, p_url: str(f, "url"), p_events: f.getAll("event").map(String), p_desc: str(f, "description") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/developer");
  return { ok: "Address added. Copy the signing secret now; it is shown once.", go: `/office/developer?r=${Date.now()}#secret=${encodeURIComponent((data as { secret: string }).secret)}` };
}
export async function webhookAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id"), what = str(f, "do");
  const l = loose(db);
  let r: { data: unknown; error: { message: string } | null };
  if (what === "test") r = await l.rpc("webhook_test", { p_org: org.id, p_id: id });
  else if (what === "remove") r = await l.rpc("webhook_endpoint_remove", { p_org: org.id, p_id: id });
  else if (what === "on" || what === "off") r = await l.rpc("webhook_endpoint_update", { p_org: org.id, p_id: id, p_events: null, p_active: what === "on" });
  else if (what === "redeliver") r = await l.rpc("webhook_redeliver", { p_org: org.id, p_delivery: id });
  else if (what === "rotate") {
    r = await l.rpc("webhook_endpoint_rotate", { p_org: org.id, p_id: id });
    if (!r.error) { revalidatePath("/office/developer"); return { ok: "New secret made. Copy it now.", go: `/office/developer?r=${Date.now()}#secret=${encodeURIComponent(String(r.data))}` }; }
  } else r = await l.rpc("webhook_sweep", { p_org: org.id });
  return r.error ? { error: friendly(r.error.message) } : done("Done.");
}

// ------------------------------------------------------------ elections
export async function saveElection(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("election_save", {
    p_org: org.id, p_id: num(f, "id"), p_title: str(f, "title"), p_desc: str(f, "description"), p_body: str(f, "body") || "association", p_chapter: num(f, "chapter_id"),
    p_electorate: str(f, "electorate") || "all_verified", p_nom_opens: iso(str(f, "nom_opens")), p_nom_closes: iso(str(f, "nom_closes")), p_vote_opens: iso(str(f, "vote_opens")), p_vote_closes: iso(str(f, "vote_closes")),
  });
  return error ? { error: friendly(error.message) } : done("Saved.", `/office/elections/${data}`);
}
export async function saveElectionPost(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("election_post_save", { p_org: org.id, p_election: num(f, "election"), p_id: num(f, "id"), p_title: str(f, "title"), p_seats: num(f, "seats") ?? 1 }, "Post saved.");
}
export async function deleteElectionPost(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("election_post_delete", { p_org: org.id, p_election: num(f, "election"), p_id: num(f, "id") }, "Removed.");
}
export async function publishElection(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const cancel = str(f, "do") === "cancel";
  return rpc("election_publish", { p_org: org.id, p_id: num(f, "id"), p_cancel: cancel }, cancel ? "Election cancelled." : "Election published. Eligible alumni have been notified.");
}
export async function nominate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("election_nominate", { p_org: org.id, p_election: num(f, "election"), p_post: num(f, "post"), p_member: num(f, "member"), p_statement: str(f, "statement") || null }, "Nomination sent.");
}
export async function decideNomination(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("election_nomination_decide", { p_org: org.id, p_id: num(f, "id"), p_accept: str(f, "decision") === "accept", p_reason: str(f, "reason") || null }, "Done.");
}
export async function withdrawNomination(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("election_withdraw", { p_org: org.id, p_id: num(f, "id") }, "Withdrawn.");
}
export async function castVote(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const choices: Record<string, unknown> = {};
  for (const [k] of f.entries()) {
    const m = /^post_(\d+)$/.exec(k);
    if (!m) continue;
    const vals = f.getAll(k).map(String).filter((v) => v && v !== "abstain").map(Number);
    choices[m[1]] = vals.length === 0 ? null : vals;
  }
  const { error } = await loose(db).rpc("election_vote", { p_org: org.id, p_id: num(f, "id"), p_choices: choices });
  return error ? { error: friendly(error.message) } : done("Your vote was recorded. It cannot be linked to you.");
}
export async function finaliseElection(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("election_finalise", { p_org: org.id, p_id: num(f, "id"), p_term_years: num(f, "years") ?? 2 });
  if (error) return { error: friendly(error.message) };
  const ties = (data?.tied_posts ?? []) as string[];
  return done(ties.length ? `Winners added to the committee. Tied posts to settle by hand: ${ties.join(", ")}.` : "Winners added to the committee.", "/office/committee");
}

// ------------------------------------------------------------ committee
export async function saveCommittee(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("committee_save", { p_org: org.id, p_id: num(f, "id"), p_name: str(f, "name"), p_chapter: num(f, "chapter_id"), p_desc: str(f, "description"), p_public: f.get("public") === "on", p_slug: str(f, "slug") }, "Saved.");
}
export async function saveOfficeBearer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("committee_member_save", { p_org: org.id, p_committee: num(f, "committee"), p_id: num(f, "id"), p_member: num(f, "member"), p_name: str(f, "name"), p_role: str(f, "role") || "member",
    p_title: str(f, "title"), p_start: str(f, "start") || null, p_end: str(f, "end") || null, p_show: f.get("show") === "on" }, "Saved.");
}
export async function removeOfficeBearer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("committee_member_remove", { p_org: org.id, p_id: num(f, "id") }, "Removed.");
}
export async function saveMeeting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("committee_meeting_save", { p_org: org.id, p_committee: num(f, "committee"), p_id: num(f, "id"), p_kind: str(f, "kind") || "meeting", p_held: str(f, "held_on"), p_title: str(f, "title"),
    p_resno: str(f, "resolution_no"), p_minutes: str(f, "minutes"), p_file_key: str(f, "file_key") || null, p_file_name: str(f, "file_name") || null, p_public: f.get("public") === "on" }, "Saved.");
}
export async function deleteMeeting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("committee_meeting_delete", { p_org: org.id, p_id: num(f, "id") }, "Removed.");
}

// ------------------------------------------------------------ engagement
export async function saveEngagement(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return rpc("engagement_setting_save", { p_org: org.id, p_event: num(f, "w_event") ?? 5, p_mentor: num(f, "w_mentor") ?? 10, p_donation: num(f, "w_donation") ?? 10, p_job: num(f, "w_job") ?? 5,
    p_profile: num(f, "w_profile") ?? 20, p_months: num(f, "months") ?? 12, p_leaderboard: f.get("leaderboard") === "on" }, "Saved.");
}
