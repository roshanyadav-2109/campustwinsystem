-- Self-test for 0366 (Alumni events, tickets, registrations, waitlist, check-in, public page). Run through:
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0366_alum_events_tickets.sql scripts/test-0366.sql
-- Rolled back; any failure raises 'FAIL ...'. 0365 and 0365b must be live.
do $$
declare
  ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; m4 bigint; ch bigint; ev bigint; ev2 bigint; evp bigint; evc bigint; tk bigint; tkp bigint; tkm bigint; tkg bigint;
  n int; st text; r record; j jsonb; reg1 bigint; reg2 bigint; reg3 bigint; regp bigint; tok text; v_slug text; missing text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-c2-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, uc, um, u1, u2, u3, u4, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum C events'), (o2, 'Sample — alum C events other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alum C events'), (o2, 'Sample — alum C events other');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id, show_in_directory) values
    (o1, 'E One', 'e1@example.com', 2010, 'verified', u1, true), (o1, 'E Two', 'e2@example.com', 2010, 'verified', u2, false),
    (o1, 'E Three', 'e3@example.com', 2011, 'verified', u3, true), (o1, 'E Four', 'e4@example.com', 2011, 'verified', u4, true);
  select id into m1 from alum.member where org_id = o1 and email = 'e1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'e2@example.com';
  select id into m3 from alum.member where org_id = o1 and email = 'e3@example.com'; select id into m4 from alum.member where org_id = o1 and email = 'e4@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, um, 'moderator', '{}');
  insert into alum.chapter (org_id, name, kind) values (o1, 'Event city', 'city'); select id into ch from alum.chapter where org_id = o1 and name = 'Event city';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, uc, 'chapter_admin', jsonb_build_object('chapters', jsonb_build_array(ch)));

  -- 1. audit trail on every new table
  select string_agg(c.relname, ', ') into missing from pg_class c
  where c.relnamespace = 'alum'::regnamespace and c.relname in ('community_setting', 'ticket_type', 'registration', 'event_committee')
    and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 1: no audit trigger on %', missing; end if;

  -- 2. who writes events: office admin anywhere, chapter admin only in their chapter, moderator never
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into alum.event (org_id, title, starts_at, capacity, max_guests, kind) values (o1, 'Small meetup', now() + interval '10 days', 2, 1, 'meetup');
  insert into alum.event (org_id, title, starts_at, visibility, kind, status) values (o1, 'Public gala', now() + interval '20 days', 'public', 'reunion', 'published');
  reset role;
  select id, e.slug into ev, v_slug from alum.event e where e.title = 'Small meetup' and e.org_id = o1; select id into evp from alum.event where title = 'Public gala' and org_id = o1;
  if v_slug is null or v_slug not like 'small-meetup-%' then raise exception 'FAIL 2: slug %', v_slug; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true); set local role authenticated;
  begin insert into alum.event (org_id, title, starts_at) values (o1, 'Moderator event', now() + interval '3 days'); raise exception 'FAIL 2: moderator wrote an event'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  begin insert into alum.event (org_id, title, starts_at) values (o1, 'No chapter', now() + interval '3 days'); raise exception 'FAIL 2: chapter admin wrote an org-wide event'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into alum.event (org_id, title, starts_at, chapter_id, visibility) values (o1, 'Chapter only', now() + interval '4 days', ch, 'chapter');
  reset role;
  select id into evc from alum.event where title = 'Chapter only' and org_id = o1;

  -- 3. a chapter-only event is invisible to someone outside the chapter, visible to a member
  insert into alum.chapter_member (org_id, chapter_id, member_id) values (o1, ch, m4);
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event where id = evc; if n <> 0 then raise exception 'FAIL 3: outsider sees chapter event'; end if;
  select count(*) into n from alum.event_overview(o1); if n <> 2 then raise exception 'FAIL 3: outsider overview %', n; end if;
  begin perform alum.event_register(evc); raise exception 'FAIL 3: outsider registered for chapter event'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event_overview(o1); if n <> 3 then raise exception 'FAIL 3: member overview %', n; end if;
  reset role;

  -- 4. free registration: confirmed, once only, capacity 2 with a guest, waitlist, promotion on cancel
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select registration_id, status into reg1, st from alum.event_register(ev, null, 1); if st <> 'confirmed' then raise exception 'FAIL 4: first %', st; end if;
  begin perform alum.event_register(ev); raise exception 'FAIL 4: registered twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.event_register(ev, null, 3); raise exception 'FAIL 4: too many guests'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  select registration_id, status into reg2, st from alum.event_register(ev); if st <> 'waitlisted' then raise exception 'FAIL 4: second should wait, got %', st; end if;
  reset role;
  if (select status from alum.rsvp where event_id = ev and member_id = m1) <> 'going' then raise exception 'FAIL 4: rsvp mirror'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.event_cancel_registration(reg1, 'Cannot come');
  reset role;
  select status into st from alum.registration where id = reg2; if st <> 'confirmed' then raise exception 'FAIL 4: waitlist not promoted (%)', st; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.event_cancel_registration(reg2); raise exception 'FAIL 4: cancelled someone else'' registration'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  update alum.registration set guests = 1 where id = reg2;
  begin update alum.event set capacity = 1 where id = ev; raise exception 'FAIL 4: capacity cut below seats'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- direct writes to registrations or the old rsvp table are refused
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin insert into alum.registration (org_id, event_id, member_id, status) values (o1, ev, m3, 'confirmed'); raise exception 'FAIL 4: direct registration insert'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into alum.rsvp (org_id, event_id, member_id, status) values (o1, ev, m3, 'going'); raise exception 'FAIL 4: direct rsvp insert'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from alum.registration where event_id = ev; if n <> 0 then raise exception 'FAIL 4: member reads others'' registrations'; end if;
  reset role;

  -- 5. paid tickets: off until switched on; amount = price x seats; hold; expiry sweep; confirm; refund
  insert into alum.ticket_type (org_id, event_id, name, price, qty, member_only) values (o1, evp, 'Gala dinner', 500, 3, true), (o1, evp, 'Guest pass', 0, null, false);
  select id into tkm from alum.ticket_type where event_id = evp and name = 'Gala dinner'; select id into tkg from alum.ticket_type where event_id = evp and name = 'Guest pass';
  update alum.event set max_guests = 2 where id = evp;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.event_register(evp, tkm, 0); raise exception 'FAIL 5: paid ticket sold while switched off'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.event_register(evp); raise exception 'FAIL 5: no ticket chosen'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  insert into alum.community_setting (org_id, paid_tickets) values (o1, true);
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select registration_id into regp from alum.event_register(evp, tkm, 2);
  reset role;
  select status into st from alum.registration where id = regp;
  if st <> 'pending_payment' or (select amount_due from alum.registration where id = regp) <> 1500 then raise exception 'FAIL 5: paid registration % %', st, (select amount_due from alum.registration where id = regp); end if;
  if alum._registration_reserve(regp) <> 1500 then raise exception 'FAIL 5: reserve amount'; end if;
  -- ticket quantity 3 is now held by that registration (3 seats); another person goes to the waitlist
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  select registration_id, status into reg3, st from alum.event_register(evp, tkm, 0); if st <> 'waitlisted' then raise exception 'FAIL 5: ticket qty not enforced (%)', st; end if;
  reset role;
  -- the hold runs out: swept, the waitlisted person is promoted to pay
  update alum.registration set hold_until = now() - interval '1 minute' where id = regp;
  j := alum.event_reminders();
  if (j ->> 'expired_holds')::int < 1 then raise exception 'FAIL 5: hold not swept %', j; end if;
  select status into st from alum.registration where id = regp; if st <> 'cancelled' then raise exception 'FAIL 5: expired hold %', st; end if;
  select status into st from alum.registration where id = reg3; if st <> 'pending_payment' then raise exception 'FAIL 5: waitlist after expiry %', st; end if;
  -- a late payment for the expired registration cannot take the seat the other person now holds
  begin perform alum._registration_confirm(regp, 1); raise exception 'FAIL 5: late payment took a held seat'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- the person on the hook pays; confirm is idempotent
  perform alum._registration_confirm(reg3, 777); perform alum._registration_confirm(reg3, 777);
  if (select status from alum.registration where id = reg3) <> 'confirmed' or (select payment_id from alum.registration where id = reg3) <> 777 then raise exception 'FAIL 5: confirm'; end if;
  perform alum._registration_refunded(reg3, 'chargeback');
  if (select status from alum.registration where id = reg3) <> 'cancelled' then raise exception 'FAIL 5: refund did not cancel'; end if;
  if has_function_privilege('authenticated', 'alum._registration_confirm(bigint,bigint)', 'execute') or has_function_privilege('authenticated', 'alum.event_register_guest(text,bigint,text,text,text,int)', 'execute') then
    raise exception 'FAIL 5: hook or guest function callable by users'; end if;

  -- 6. guests on the public page: member-only ticket refused, free guest pass works, duplicate email refused, non-public event unreachable
  select e.slug into v_slug from alum.event e where e.id = evp;
  begin perform alum.event_register_guest(v_slug, tkm, 'Guest G', 'g@example.com'); raise exception 'FAIL 6: guest took member ticket'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select registration_id, status, qr_token into reg1, st, tok from alum.event_register_guest(v_slug, tkg, 'Guest G', 'G@example.com', null, 1);
  if st <> 'confirmed' then raise exception 'FAIL 6: guest %', st; end if;
  begin perform alum.event_register_guest(v_slug, tkg, 'Guest H', 'g@example.com'); raise exception 'FAIL 6: duplicate email'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.event_register_guest((select e.slug from alum.event e where e.id = ev), null, 'Guest I', 'i@example.com'); raise exception 'FAIL 6: non-public event'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := alum.event_public(v_slug);
  if j is null or jsonb_array_length(j -> 'tickets') <> 2 or j ->> 'title' <> 'Public gala' or j::text like '%g@example.com%' then raise exception 'FAIL 6: public data %', j; end if;
  if alum.event_public((select e.slug from alum.event e where e.id = ev)) is not null then raise exception 'FAIL 6: members-only event is public'; end if;
  j := alum.event_ticket_public(tok); if j ->> 'status' <> 'confirmed' or (j ->> 'seats')::int <> 2 then raise exception 'FAIL 6: ticket page %', j; end if;

  -- 7. check-in by QR token and by search; twice is "already"; other event's ticket refused; non-admin refused; undo
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.event_checkin(evp, tok); raise exception 'FAIL 7: alumnus checked someone in'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.event_checkin(evp, tok); if not (j ->> 'ok')::boolean or j ->> 'message' <> 'Checked in' then raise exception 'FAIL 7: checkin %', j; end if;
  j := alum.event_checkin(evp, tok); if not (j ->> 'already')::boolean then raise exception 'FAIL 7: second scan %', j; end if;
  j := alum.event_checkin(ev, tok); if (j ->> 'ok')::boolean then raise exception 'FAIL 7: ticket worked for another event'; end if;
  select count(*) into n from alum.event_checkin_search(evp, 'guest g'); if n <> 1 then raise exception 'FAIL 7: search %', n; end if;
  j := alum.event_checkin(evp, null, reg1, true); if not (j ->> 'undone')::boolean then raise exception 'FAIL 7: undo'; end if;
  j := alum.event_checkin(evp, null, regp); if (j ->> 'ok')::boolean then raise exception 'FAIL 7: cancelled registration checked in'; end if;
  select count(*) into n from alum.event_attendance(evp); if n < 2 then raise exception 'FAIL 7: attendance rows %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event_attendance(evp); if n <> 0 then raise exception 'FAIL 7: attendance sheet for alumnus'; end if;
  reset role;

  -- 8. who is coming: only people who allow it (E Two opted out), plus the total
  insert into alum.registration (org_id, event_id, member_id, status) values (o1, evp, m1, 'confirmed'), (o1, evp, m2, 'confirmed');
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*), max(confirmed_total) into n, st from alum.event_attendees(evp);
  reset role;
  if n <> 1 or st::int <> 2 then raise exception 'FAIL 8: attendees % total %', n, st; end if;

  -- 9. reminders once, a stranger from another organisation sees and does nothing
  update alum.event set starts_at = now() + interval '5 hours' where id = ev2 or id = ev;
  j := alum.event_reminders(); if (j ->> 'events_reminded')::int < 1 then raise exception 'FAIL 9: reminders %', j; end if;
  j := alum.event_reminders(); if (j ->> 'events_reminded')::int <> 0 then raise exception 'FAIL 9: reminded twice'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.event; if n <> 0 then raise exception 'FAIL 9: stranger sees events'; end if;
  select count(*) into n from alum.event_overview(o1); if n <> 0 then raise exception 'FAIL 9: stranger overview'; end if;
  reset role;

  -- 10. online link: set by a manager (https only), shown only to confirmed registrants and managers, column not readable directly
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.event_set_meeting(evp, 'own', 'https://zoom.us/j/12345', null, null);
  begin perform alum.event_set_meeting(evp, 'own', 'http://bad.example', null, null); raise exception 'FAIL 10: http link accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if alum.event_join_link(evp) is distinct from 'https://zoom.us/j/12345' then raise exception 'FAIL 10: manager link'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  if alum.event_join_link(evp) is not null then raise exception 'FAIL 10: link shown to a non-registrant'; end if;
  begin perform online_url from alum.event limit 1; raise exception 'FAIL 10: link column readable'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  if alum.event_join_link(evp) is distinct from 'https://zoom.us/j/12345' then raise exception 'FAIL 10: registrant link'; end if;
  begin perform alum.meeting_connect(o1, 'google', 'x', 'token'); raise exception 'FAIL 10: alumnus connected a calendar'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
end $$;
