-- 01 profile: student_profile (0997 fields included), student_identity, guardians (occupation, organisation, income band), test phone numbers.
-- Only fills what is empty (coalesce), so a re-run never overwrites what a tester edited.
create temp table _g on commit drop as
select gs.student_id, g.id gid, g.relation, g.full_name gname
  from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id
 where gs.school_id = pg_temp.qa_id();

-- guardians: occupation / organisation / income band, phone on the test range 90000 xxxxx
update public.guardian g set
  occupation   = coalesce(g.occupation, split_part(w.p, '|', 1)),
  organisation = coalesce(g.organisation, split_part(w.p, '|', 2)),
  income_band  = coalesce(g.income_band, (array['Below 3 lakh','3 to 6 lakh','6 to 12 lakh','12 to 25 lakh','Above 25 lakh'])[1 + least(4, pg_temp.hz(g.id::text||'i', 7) / 2)]),
  phone        = '90000' || lpad((10000 + pg_temp.hz(g.id::text||'p', 89999))::text, 5, '0')
  from (select id, (array['Business owner|Self employed','Government servant|State Government of Rajasthan','Teacher|Private school','Chartered accountant|Own practice','Engineer|Infosys','Doctor|Private clinic','Farmer|Agriculture','Shopkeeper|Wholesale trade','Bank officer|State Bank of India','Homemaker|Home','Advocate|District court','Software professional|HCL Technologies','Contractor|Self employed','Transport operator|Rajasthan Roadways'])[1 + pg_temp.hz(id::text||'o', 14)] p from public.guardian) w
where w.id = g.id and g.school_id = pg_temp.qa_id() and (g.phone is null or g.phone !~ '^90000' or g.occupation is null);

update public.student s set phone = '90001' || lpad((10000 + pg_temp.hz(s.id::text||'p', 89999))::text, 5, '0')
 where s.school_id = pg_temp.qa_id() and s.phone is null and exists (select 1 from qa_s where higher);

-- identity
insert into public.student_identity (student_id, school_id, apaar_id, pen, aadhaar_last4, category, religion, minority, special_needs, bpl, disadvantaged)
select s.id, s.school_id,
  lpad((200000000000 + pg_temp.hz(s.id::text||'a', 99999999) * 7)::text, 12, '0'),
  case when not q.higher then lpad((30000000000 + pg_temp.hz(s.id::text||'n', 99999999) * 5)::text, 11, '0') end,
  lpad(pg_temp.hz(s.id::text||'d', 9999)::text, 4, '0'),
  (array['general','general','general','obc','obc','obc','sc','st','ews','general'])[1 + pg_temp.hz(s.id::text||'c', 10)],
  (array['Hindu','Hindu','Hindu','Hindu','Hindu','Hindu','Muslim','Sikh','Jain','Christian'])[1 + pg_temp.hz(s.id::text||'r', 10)],
  'none', false, false, false
from public.student s cross join qa_s q where s.school_id = q.id
on conflict (student_id) do update set
  apaar_id = coalesce(public.student_identity.apaar_id, excluded.apaar_id), pen = coalesce(public.student_identity.pen, excluded.pen),
  aadhaar_last4 = coalesce(public.student_identity.aadhaar_last4, excluded.aadhaar_last4), category = coalesce(public.student_identity.category, excluded.category),
  religion = coalesce(public.student_identity.religion, excluded.religion);
update public.student_identity i set minority = case i.religion when 'Muslim' then 'muslim' when 'Sikh' then 'sikh' when 'Jain' then 'jain' when 'Christian' then 'christian' else 'none' end
 where i.school_id = pg_temp.qa_id() and i.minority = 'none' and i.religion <> 'Hindu';
update public.student_identity i set bpl = (pg_temp.hz(i.student_id::text||'b', 20) = 0), disadvantaged = (i.category in ('sc','st'))
 where i.school_id = pg_temp.qa_id() and not i.bpl and not i.disadvantaged;

-- profile
insert into public.student_profile (student_id, school_id, admission_date, admitted_class, previous_school, mother_tongue, nationality, place_of_birth, blood_group, house,
  address_line, city, state, pincode, allergies, emergency_name, emergency_phone, mother_name, father_name, height_cm, weight_kg, medium, prev_result, prev_percent,
  admission_quota, admission_programme, qual_board, qual_exam, qual_year, qual_roll_no, qual_marks, qual_max_marks, qual_percent,
  perm_same, perm_line1, perm_line2, perm_city, perm_district, perm_state, perm_pincode, perm_country)
select s.id, s.school_id,
  -- admission date: higher education on 1 July of the entry year; schools on 1 April of a year before the current class started
  case when q.higher then make_date(2026 - coalesce(c.year_no, 1) + 1, 7, 1 + pg_temp.hz(s.id::text||'ad', 15))
       else make_date(2026 - least(c.level - 1, 4) + 0, 4, 1 + pg_temp.hz(s.id::text||'ad', 20)) end,
  case when q.higher then coalesce(pr.name, c.name) else (array['I','I','III','IV','V','VI'])[1 + least(5, pg_temp.hz(s.id::text||'ac', 4))] end,
  case when q.higher then (array['Government Senior Secondary School','Mahatma Gandhi Public School','Saraswati Vidya Mandir','Delhi Public School','Kendriya Vidyalaya','St. Xavier''s Senior Secondary'])[1 + pg_temp.hz(s.id::text||'ps', 6)] || ', ' || (array['Jaipur','Ajmer','Kota','Sikar','Alwar','Jodhpur','Bikaner','Udaipur'])[1 + pg_temp.hz(s.id::text||'pc', 8)]
       else (array['Little Flower Nursery School','Bright Beginnings Play School','Kidzee','Euro Kids','Sunrise Nursery School'])[1 + pg_temp.hz(s.id::text||'ps', 5)] end,
  (array['Hindi','Hindi','Hindi','Hindi','Rajasthani','Marwari','Sindhi','Punjabi','Urdu','Gujarati'])[1 + pg_temp.hz(s.id::text||'mt', 10)],
  'Indian',
  q2.place,
  (array['A+','B+','O+','AB+','A-','B-','O-','AB-','O+','B+','A+','O+'])[1 + pg_temp.hz(s.id::text||'bg', 12)],
  case when not q.higher then (array['Aravali','Ranthambore','Chambal','Thar'])[1 + pg_temp.hz(s.id::text||'h', 4)] end,
  (10 + pg_temp.hz(s.id::text||'ad1', 290)) || ', ' || (array['Shastri Nagar','Vaishali Nagar','Civil Lines','Adarsh Colony','Gandhi Nagar','Nehru Vihar','Model Town','Shyam Nagar'])[1 + pg_temp.hz(s.id::text||'ad2', 8)],
  q2.place, 'Rajasthan',
  (array['302001','302017','305001','324005','313001','342001','334001'])[1 + pg_temp.hz(q2.place, 7)],
  case when pg_temp.hz(s.id::text||'al', 12) = 0 then 'Dust' when pg_temp.hz(s.id::text||'al', 12) = 1 then 'Peanuts' end,
  coalesce(g.gname, 'Parent'), '90000' || lpad((10000 + pg_temp.hz(s.id::text||'ep', 89999))::text, 5, '0'),
  coalesce(m.gname, (array['Sunita','Kavita','Rekha','Anita','Seema','Mamta','Poonam','Usha'])[1 + pg_temp.hz(s.id::text||'mn', 8)] || ' ' || split_part(s.full_name, ' ', 2)),
  coalesce(f.gname, (array['Rajesh','Mahesh','Suresh','Dinesh','Ramesh','Mukesh','Anil','Sanjay'])[1 + pg_temp.hz(s.id::text||'fn', 8)] || ' ' || split_part(s.full_name, ' ', 2)),
  case when q.higher then round((s2.hgt)::numeric, 1) else round((s2.hgt - (16 - c.level - 5) * 3)::numeric, 1) end,
  case when q.higher then round((s2.wgt)::numeric, 1) else round((s2.wgt - (16 - c.level - 5) * 2.2)::numeric, 1) end,
  case when pg_temp.hz(s.id::text||'me', 5) = 0 then 'Hindi' else 'English' end,
  case when q.higher then 'passed' else 'promoted' end,
  case when q.higher then null else 55 + pg_temp.hz(s.id::text||'pp', 40) end,
  -- admission quota and programme (0997): colleges and universities only
  case when q.higher then (array['General merit','General merit','General merit','Management quota','Rajasthan state quota','Sports quota','Staff ward','NRI quota'])[1 + pg_temp.hz(s.id::text||'aq', 8)] end,
  case when q.higher then coalesce(pr.name, c.name) end,
  case when q.higher then case when pr.level = 'pg' then 'University of Rajasthan' else (array['CBSE','CBSE','RBSE (Rajasthan Board)','RBSE (Rajasthan Board)','RBSE (Rajasthan Board)','CISCE'])[1 + pg_temp.hz(s.id::text||'qb', 6)] end end,
  case when q.higher then case when pr.level = 'pg' then 'Bachelor''s degree' else 'Senior Secondary (Class XII)' end end,
  case when q.higher then 2026 - coalesce(c.year_no, 1) - case when pr.level = 'pg' then 2 else 0 end end,
  case when q.higher then (100000 + pg_temp.hz(s.id::text||'qr', 899999))::text end,
  case when q.higher then round(s3.pct * (case when pr.level = 'pg' then 800 else 500 end) / 100.0, 0) end,
  case when q.higher then case when pr.level = 'pg' then 800 else 500 end end,
  case when q.higher then s3.pct end,
  (pg_temp.hz(s.id::text||'pm', 10) < 7),
  null, null, null, null, null, null, 'India'
from public.student s
join qa_s q on q.id = s.school_id
join public.school q2 on q2.id = s.school_id
left join public.student_enrollment e on e.student_id = s.id and e.academic_year_id = (select id from public.academic_year where school_id = s.school_id and is_current)
left join public.section sec on sec.id = e.section_id
left join public.class c on c.id = sec.class_id
left join public.programme pr on pr.id = c.programme_id
left join _g g on g.student_id = s.id and g.relation in ('Father','Mother') and g.gid = (select min(gid) from _g x where x.student_id = s.id)
left join lateral (select gname from _g x where x.student_id = s.id and x.relation = 'Father' order by gid limit 1) f on true
left join lateral (select gname from _g x where x.student_id = s.id and x.relation = 'Mother' order by gid limit 1) m on true
cross join lateral (select 150 + pg_temp.hz(s.id::text||'ht', 30) + case s.gender::text when 'male' then 10 else 0 end hgt,
                           45 + pg_temp.hz(s.id::text||'wt', 25) + case s.gender::text when 'male' then 6 else 0 end wgt) s2
cross join lateral (select round((55 + pg_temp.hz(s.id::text||'qp', 4000) / 100.0)::numeric, 1) pct) s3
on conflict (student_id) do update set
  admission_date = coalesce(public.student_profile.admission_date, excluded.admission_date),
  admitted_class = coalesce(public.student_profile.admitted_class, excluded.admitted_class),
  previous_school = coalesce(public.student_profile.previous_school, excluded.previous_school),
  mother_tongue = coalesce(public.student_profile.mother_tongue, excluded.mother_tongue),
  nationality = coalesce(public.student_profile.nationality, excluded.nationality),
  place_of_birth = coalesce(public.student_profile.place_of_birth, excluded.place_of_birth),
  blood_group = coalesce(public.student_profile.blood_group, excluded.blood_group),
  house = coalesce(public.student_profile.house, excluded.house),
  address_line = coalesce(public.student_profile.address_line, excluded.address_line),
  city = coalesce(public.student_profile.city, excluded.city), state = coalesce(public.student_profile.state, excluded.state),
  pincode = coalesce(public.student_profile.pincode, excluded.pincode),
  emergency_name = coalesce(public.student_profile.emergency_name, excluded.emergency_name),
  emergency_phone = coalesce(public.student_profile.emergency_phone, excluded.emergency_phone),
  mother_name = coalesce(public.student_profile.mother_name, excluded.mother_name), father_name = coalesce(public.student_profile.father_name, excluded.father_name),
  height_cm = coalesce(public.student_profile.height_cm, excluded.height_cm), weight_kg = coalesce(public.student_profile.weight_kg, excluded.weight_kg),
  medium = coalesce(public.student_profile.medium, excluded.medium), prev_result = coalesce(public.student_profile.prev_result, excluded.prev_result),
  prev_percent = coalesce(public.student_profile.prev_percent, excluded.prev_percent),
  admission_quota = coalesce(public.student_profile.admission_quota, excluded.admission_quota),
  admission_programme = coalesce(public.student_profile.admission_programme, excluded.admission_programme),
  qual_board = coalesce(public.student_profile.qual_board, excluded.qual_board), qual_exam = coalesce(public.student_profile.qual_exam, excluded.qual_exam),
  qual_year = coalesce(public.student_profile.qual_year, excluded.qual_year), qual_roll_no = coalesce(public.student_profile.qual_roll_no, excluded.qual_roll_no),
  qual_marks = coalesce(public.student_profile.qual_marks, excluded.qual_marks), qual_max_marks = coalesce(public.student_profile.qual_max_marks, excluded.qual_max_marks),
  qual_percent = coalesce(public.student_profile.qual_percent, excluded.qual_percent), perm_country = coalesce(public.student_profile.perm_country, excluded.perm_country);

-- permanent address: the same as current for most, a home town for the rest
update public.student_profile p set
  perm_line1 = case when p.perm_same then p.address_line else (10 + pg_temp.hz(p.student_id::text||'pl', 200)) || ', Main Road, ' || (array['Ward 4','Ward 7','Near Bus Stand','Near Panchayat Bhawan'])[1 + pg_temp.hz(p.student_id::text||'pw', 4)] end,
  perm_line2 = null,
  perm_city = case when p.perm_same then p.city else (array['Sikar','Alwar','Churu','Nagaur','Bhilwara','Pali','Barmer','Jhunjhunu','Tonk','Sawai Madhopur'])[1 + pg_temp.hz(p.student_id::text||'pt', 10)] end,
  perm_district = case when p.perm_same then p.city else (array['Sikar','Alwar','Churu','Nagaur','Bhilwara','Pali','Barmer','Jhunjhunu','Tonk','Sawai Madhopur'])[1 + pg_temp.hz(p.student_id::text||'pt', 10)] end,
  perm_state = 'Rajasthan',
  perm_pincode = case when p.perm_same then p.pincode else (array['332001','301001','331001','341001','311001','306401','344001','333001','304001','322001'])[1 + pg_temp.hz(p.student_id::text||'pt', 10)] end
 where p.school_id = pg_temp.qa_id() and p.perm_line1 is null;
