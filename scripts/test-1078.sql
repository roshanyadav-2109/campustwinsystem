-- Self-test for 1078 (gender "prefer not to say"). Rolled back by the runner; raises on failure. Changes no data.
do $$
begin
  assert exists (select 1 from pg_enum where enumtypid = 'public.gender_type'::regtype and enumlabel = 'undisclosed'), 'student enum value';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.staff'::regclass and conname = 'staff_gender_check') like '%undisclosed%', 'staff check';
end $$;
