import type { PicName } from "@/lib/pictures";
/** The picture of a kind of leave, by the words in its name (every institution names its own). */
export const leavePic = (name: string): PicName =>
  /sick|medical|health/i.test(name) ? "shield" : /earn|privilege|annual|vacation/i.test(name) ? "plant" : /mater|pater|child|adopt/i.test(name) ? "people" : /comp|extra|over/i.test(name) ? "clock"
  : /study|duty|exam|training/i.test(name) ? "student" : /bereave|special/i.test(name) ? "letter" : /unpaid|without|loss/i.test(name) ? "door" : "leave";
