-- 0826 Indexes for the foreign keys that had none, on every table over 2,000 rows (25 keys, listed from the live catalogue
-- 2026-12-06). Without them, deleting or re-keying a referenced row reads the whole referencing table: a staff delete read all
-- of acad.attendance_record (397,308 rows) and exam.mark (138,532) and took 2.6 s on average (the cloud's statistics,
-- 801 calls). The same holds for deleting a voucher (fin.voucher_item and fin.gl_entry are keyed to it by (org_id, voucher_id),
-- which their existing indexes do not cover), a student, a profile or an employee.
-- Built without blocking writes (concurrently), so this file runs outside a transaction. Idempotent (if not exists).
-- migrate: no-transaction

create index concurrently if not exists attendance_record_subject_id_fk_idx on acad.attendance_record (subject_id);  -- -> subject, 397308 rows
create index concurrently if not exists attendance_record_academic_year_id_fk_idx on acad.attendance_record (academic_year_id);  -- -> academic_year, 397308 rows
create index concurrently if not exists attendance_record_marked_by_fk_idx on acad.attendance_record (marked_by);  -- -> staff, 397308 rows
create index concurrently if not exists mark_entered_by_fk_idx on exam.mark (entered_by);  -- -> staff, 138532 rows
create index concurrently if not exists absence_notice_academic_year_id_fk_idx on acad.absence_notice (academic_year_id);  -- -> academic_year, 48684 rows
create index concurrently if not exists absence_notice_explained_by_fk_idx on acad.absence_notice (explained_by);  -- -> profile, 48684 rows
create index concurrently if not exists assessment_backlog_batch_id_fk_idx on exam.assessment (backlog_batch_id);  -- -> exam.backlog_batch, 4400 rows
create index concurrently if not exists assessment_created_by_fk_idx on exam.assessment (created_by);  -- -> staff, 4400 rows
create index concurrently if not exists assessment_exam_paper_id_fk_idx on exam.assessment (exam_paper_id);  -- -> exam.exam_paper, 4400 rows
create index concurrently if not exists assessment_released_by_fk_idx on exam.assessment (released_by);  -- -> staff, 4400 rows
create index concurrently if not exists assessment_submitted_by_fk_idx on exam.assessment (submitted_by);  -- -> staff, 4400 rows
create index concurrently if not exists assessment_assessment_type_id_fk_idx on exam.assessment (assessment_type_id);  -- -> exam.assessment_type, 4400 rows
create index concurrently if not exists fee_invoice_instalment_id_fk_idx on fees.fee_invoice (instalment_id);  -- -> fees.fee_instalment, 3802 rows
create index concurrently if not exists guardian_student_student_id_fk_idx on guardian_student (student_id);  -- -> student, 3719 rows
create index concurrently if not exists fee_payment_group_id_fk_idx on fees.fee_payment (group_id);  -- -> fees.receipt_group, 3353 rows
create index concurrently if not exists fee_payment_reversal_of_fk_idx on fees.fee_payment (reversal_of);  -- -> fees.fee_payment, 3353 rows
create index concurrently if not exists fee_payment_approval_id_fk_idx on fees.fee_payment (approval_id);  -- -> fees.fee_approval, 3353 rows
create index concurrently if not exists gl_entry_org_id_party_id_fk_idx on fin.gl_entry (org_id,party_id);  -- -> fin.party, 3100 rows
create index concurrently if not exists gl_entry_org_id_voucher_id_fk_idx on fin.gl_entry (org_id,voucher_id);  -- -> fin.voucher, 3100 rows
create index concurrently if not exists gl_entry_org_id_fund_id_fk_idx on fin.gl_entry (org_id,fund_id);  -- -> fin.fund, 3100 rows
create index concurrently if not exists gl_entry_org_id_cost_centre_id_fk_idx on fin.gl_entry (org_id,cost_centre_id);  -- -> fin.cost_centre, 3100 rows
create index concurrently if not exists voucher_item_org_id_account_id_fk_idx on fin.voucher_item (org_id,account_id);  -- -> fin.account, 2969 rows
create index concurrently if not exists voucher_item_org_id_voucher_id_fk_idx on fin.voucher_item (org_id,voucher_id);  -- -> fin.voucher, 2969 rows
create index concurrently if not exists voucher_item_org_id_cost_centre_id_fk_idx on fin.voucher_item (org_id,cost_centre_id);  -- -> fin.cost_centre, 2969 rows
create index concurrently if not exists attendance_org_id_employee_id_fk_idx on hr.attendance (org_id,employee_id);  -- -> hr.employee, 2291 rows
