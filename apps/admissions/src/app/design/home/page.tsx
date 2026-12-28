import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { Dashboard, type Dash } from "@/components/dash/dashboard";
import type { Ctx } from "@/lib/context";

export const dynamic = "force-dynamic";

// The dashboard with made-up people and numbers, to look at the design. Only on a developer's own computer.
export default function DesignHome() {
  if (process.env.NODE_ENV === "production") notFound();
  const ctx = {
    email: "admissions@college.test", org: { id: "00000000-0000-0000-0000-000000000000", name: "Aravali Institute of Technology" }, orgs: [{ id: "1", name: "x" }], role: "head", roles: ["head"],
    isHead: true, isCounsellor: true, isVerifier: true, isOffice: true, isOwner: false, readOnly: false, brand: { name: "Aravali Institute of Technology", kind: "college" }, billing: { status: "active", trialDaysLeft: null },
  } as unknown as Ctx;
  const src = { g: { kind: "ad_google", name: "Google Ads" }, f: { kind: "ad_meta", name: "Facebook" }, w: { kind: "web_form", name: "Website" }, p: { kind: "phone", name: "Calls" }, a: { kind: "aggregator", name: "Shiksha" }, i: { kind: "ad_meta", name: "Instagram" }, k: { kind: "walk_in", name: "Walk-in" }, h: { kind: "whatsapp", name: "WhatsApp" } };
  const d: Dash = {
    today: 46, late: 18, unassigned: 7, extra: { n: 12, t: "Leads to check", href: "/leads/feeds" },
    reached: { new: 4892, contacted: 3914, interested: 2380, visited: 1260, applied: 934, admitted: 412 },
    sources: [
      { id: 1, ...src.g, leads: 1692, applied: 334, admitted: 152 }, { id: 2, ...src.f, leads: 1186, applied: 215, admitted: 88 }, { id: 3, ...src.a, leads: 845, applied: 156, admitted: 62 },
      { id: 4, ...src.w, leads: 583, applied: 128, admitted: 61 }, { id: 5, ...src.i, leads: 341, applied: 71, admitted: 35 }, { id: 6, ...src.h, leads: 245, applied: 30, admitted: 14 },
    ],
    buckets: ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    series: [{ id: 1, values: [148, 214, 302, 341, 288, 399] }, { id: 2, values: [96, 171, 188, 254, 219, 258] }, { id: 3, values: [58, 102, 166, 142, 176, 201] }],
    latest: [
      { id: 1, name: "Aarav Mehta", programme: "B.Tech CSE", stage: "new", source: src.g, owner: "Ananya Rao", ago: "2 min ago" }, { id: 2, name: "Priya Sharma", programme: "MBA", stage: "contacted", source: src.f, owner: "Rohit Nair", ago: "15 min ago" },
      { id: 3, name: "Rohan Kapoor", programme: "BBA", stage: "interested", source: src.w, owner: "Kavya Iyer", ago: "1 hour ago" }, { id: 4, name: "Sneha Verma", programme: "B.Des", stage: "visit_booked", source: src.i, owner: "Aman Gill", ago: "2 hours ago" },
      { id: 5, name: "Kunal Singh", programme: "B.Com", stage: "applied", source: src.a, owner: "Neha Das", ago: "3 hours ago" }, { id: 6, name: "Farhan Ali", programme: "B.Sc Physics", stage: "new", source: src.h, owner: null, ago: "5 hours ago" },
    ],
    callFirst: [
      { id: 7, name: "Meera Pillai", programme: "B.Tech CSE", score: 92, why: "Visited twice, form half filled", act: "Call today to finish the form" },
      { id: 8, name: "Dev Khanna", programme: "MBA", score: 78, why: "Asked for the fee and hostel", act: "Call today with the fee details" },
      { id: 9, name: "Ishita Roy", programme: "BBA", score: 54, why: "Missed our call yesterday", act: "Try again after 5 pm" },
    ],
    follow: [
      { id: 11, name: "Aditi Joshi", kind: "call", text: "Call about the hostel", when: "Yesterday", late: true }, { id: 12, name: "Harsh Vora", kind: "whatsapp", text: "Send the document list", when: "11:30 am", late: false },
      { id: 13, name: "Nisha Thomas", kind: "visit", text: "Campus visit with parents", when: "2:00 pm", late: false }, { id: 14, name: "Yash Patil", kind: "other", text: "Offer letter reply due", when: "Tomorrow", late: false },
    ],
    people: [{ id: "1", name: "Ananya Rao", leads: 612, applied: 148, late: 2 }, { id: "2", name: "Rohit Nair", leads: 540, applied: 121, late: 4 }, { id: "3", name: "Kavya Iyer", leads: 498, applied: 117, late: 1 }, { id: "4", name: "Aman Gill", leads: 430, applied: 82, late: 6 }, { id: "5", name: "Neha Das", leads: 388, applied: 74, late: 5 }],
    filters: [
      { name: "when", label: "Dates", icon: "attendance", value: "", options: [["", "This admission year"], ["30", "Last 30 days"], ["7", "Last 7 days"]] },
      { name: "programme", label: "Programme", icon: "classes", value: "", options: [["", "All programmes"], ["1", "B.Tech CSE"]] },
      { name: "source", label: "Source", icon: "announcements", value: "", options: [["", "All sources"], ["1", "Google Ads"]] },
      { name: "owner", label: "Counsellor", icon: "team", value: "", options: [["", "All counsellors"], ["1", "Ananya Rao"]] },
    ],
  };
  return <Shell ctx={ctx}><Dashboard d={d} canAdd head /></Shell>;
}
