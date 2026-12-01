-- The date a requester is told to expect an answer by: the SLA clock's due time (package C) when there is one, else the old deadline.
create or replace function desk.expected_by(t desk.ticket) returns timestamptz language sql stable as $$ select coalesce(t.resolve_due, t.resolve_by) $$;
