// Shapes shared by the notice board (page, forms, cards). The numbers come from the database functions of migration 0994.
export type NoticeLabel = "urgent" | "important";

export type NoticePoll = {
  multiple: boolean;
  results: "after_vote" | "after_close";
  closes_at: string | null;
  closed: boolean;
  voted: number[];
  show: boolean;
  options: { id: number; label: string; count: number | null }[];
  voters: number | null;
};

export type NoticeExtra = {
  label: NoticeLabel | null;
  reactions: boolean;
  comments: boolean;
  can: boolean; // may this person react, comment and vote (parents of colleges and universities may not)
  sender: boolean; // the sender, or the principal / office
  like: number;
  ack: number;
  mine: "like" | "ack" | null;
  comment_count: number;
  read: boolean;
  poll: NoticePoll | null;
};

export type Deadline = { kind: "fee" | "homework" | "exam" | "window"; title: string; due: string; link: string; who: string | null };

// What the sender picks while writing a notice.
export type NoticeChoices = {
  label: "" | NoticeLabel;
  reactions: boolean;
  comments: boolean;
  poll: boolean;
  options: string; // one choice per line
  multiple: boolean;
  results: "after_vote" | "after_close";
  closesOn: string; // yyyy-mm-dd or ""
};

export const emptyChoices: NoticeChoices = { label: "", reactions: false, comments: false, poll: false, options: "", multiple: false, results: "after_vote", closesOn: "" };

export function choicesUsed(c: NoticeChoices) {
  return !!c.label || c.reactions || c.comments || c.poll;
}
