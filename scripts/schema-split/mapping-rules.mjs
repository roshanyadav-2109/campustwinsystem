// Builds the CampusTwin table -> area mapping from the LIVE public schema (run once; result saved to eternity-plans/schema-split/mapping.csv).
// Usage: node scripts/schema-split/mapping-rules.mjs > mapping.csv
import { q } from "./db.mjs";

const exact = {
  // stays in public: institution core, shared lifecycle records, integrations, platform
  public: `academic_unit academic_year class class_subject department guardian guardian_student person_membership platform_owner plan_request
    position_log position_title profile programme school section section_batch_member semester staff staff_position student student_enrollment
    student_identity student_profile subject university teacher_allotment certificate id_card parent_code parent_code_try student_transfer transfer_request
    discipline_incident health_visit medicine_dose student_checkup student_condition student_medical_document student_medical_note student_medicine
    student_sports_fitness student_vaccination payroll_run payslip staff_attendance staff_contact_card staff_leave staff_leave_type staff_salary
    drive_connection drive_folder drive_invite ms_drive_connection ms_drive_folder personal_drive_connection personal_drive_folder personal_ms_connection
    personal_ms_folder file_deletion_plan file_hold file_policy file_retention support_assignment support_grant support_officer support_request
    ct_api_key ct_api_key_use ct_import_run ct_webhook_delivery ct_webhook_endpoint meritto_intake meritto_log meritto_setting event sla_policy
    admission_booking admission_document admission_enquiry admission_followup admission_seat admission_slot`,
  acad: `course course_equivalence course_flag course_outcome course_prerequisite course_registration course_reply course_ta course_thread course_vote
    course_waitlist elective_preference external_credit prerequisite_waiver programme_course registration_override semester_registration
    semester_window_change co_po_map programme_outcome lesson_log lesson_material syllabus_topic syllabus_unit substitution staff_unavailable
    absence_notice leave_application relaxation_request relaxation_step promotion promotion_recommendation student_mentor mentee_note
    convocation convocation_entry portfolio_item portfolio_share`,
  exam: `assessment assessment_co assessment_type mark cia_signoff course_result course_result_revision semester_result backlog_batch backlog_batch_member
    reval_request supp_registration eval_component eval_grade eval_scheme hpc_input observation slippage_flag monthly_report question_paper
    question_paper_access transcript_issue transcript_request geo_zone v_mark_detail v_section_distribution v_section_subject_summary v_student_subject_trend`,
  fees: `student_concession payment_event payment_gateway payment_order payment_profile`,
  ops: `front_desk_log visitor student_transport facility facility_booking asset asset_event maintenance_log maintenance_request pm_schedule
    work_order work_order_part`,
  comms: `announcement feedback form form_question form_response`,
  audit: `audit_log access_daily access_event access_log_setting sign_in_log`,
};
const prefix = [
  ["talk_", "talk"], ["access_event_", "audit"], ["fee_", "fees"], ["notification", "comms"],
  ["exam_", "exam"], ["report_", "exam"], ["test_", "exam"],
  ["attendance_", "acad"], ["homework", "acad"], ["timetable_", "acad"], ["obe_", "acad"], ["graduation_", "acad"], ["clearance_", "acad"],
  ["hostel", "ops"], ["mess_", "ops"], ["bus", "ops"], ["route", "ops"], ["trip", "ops"], ["transport_", "ops"], ["library_", "ops"],
  ["gate_", "ops"], ["inventory_", "ops"], ["ops_", "ops"],
];
const byName = {};
for (const [area, list] of Object.entries(exact)) for (const t of list.split(/\s+/).filter(Boolean)) byName[t] = area;

const rows = await q(`select relname, relkind, relispartition from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','v','m') order by relname`);
const out = ["table,area,kind"];
const missing = [];
for (const r of rows) {
  let area = byName[r.relname];
  if (!area) for (const [p, a] of prefix) if (r.relname.startsWith(p)) { area = a; break; }
  if (!area) { missing.push(r.relname); continue; }
  out.push(`${r.relname},${area},${r.relispartition ? "partition" : r.relkind === "v" ? "view" : r.relkind === "p" ? "partitioned" : "table"}`);
}
if (missing.length) { console.error("UNASSIGNED:", missing.join(" ")); process.exit(1); }
console.log(out.join("\n"));
