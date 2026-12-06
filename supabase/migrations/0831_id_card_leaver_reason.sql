-- 0831 A student who left the institution: scanning their ID card said "replaced or reported lost", because leaving revokes the
-- card (0620, reason "Left the institution") and any revoked card was reported as lost. The card was rightly invalid; a card
-- revoked for leaving now says the student has left. Every other case reads as before. Found by test-id-cards.
begin;

CREATE OR REPLACE FUNCTION public.verify_id_card(p_token text)
 RETURNS TABLE(student_name text, class_label text, school_name text, school_place text, year_name text, valid boolean, reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.full_name,
         (select c.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
           where e.student_id = s.id and e.academic_year_id = k.academic_year_id limit 1),
         sc.name, sc.place, y.name,
         k.status = 'active' and s.status = 'active' and y.is_current,
         case when k.status = 'revoked' and k.revoke_reason = 'Left the institution' then 'The student has left the institution.'
              when k.status = 'revoked' then 'This card has been replaced or reported lost.'
              when s.status <> 'active' then 'The student has left the institution.'
              when not y.is_current then 'This card was for an earlier academic year.'
              else null end
  from public.id_card k
  join public.student s on s.id = k.student_id
  join public.school sc on sc.id = k.school_id
  join public.academic_year y on y.id = k.academic_year_id
  where k.verify_token = p_token and length(p_token) >= 32;
$function$;

commit;
