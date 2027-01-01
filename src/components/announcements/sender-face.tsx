"use client";
// The face of who sent a notice, before its title on a phone.
import { StaffFace } from "@/ui/student-name";
import { SubjectMark } from "@/phone/subject";

export const SenderFace = ({ id, from }: { id?: number | null; from: string }) => (id ? <StaffFace id={id} name={from} size={42} still /> : <SubjectMark name={from} />);
