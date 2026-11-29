-- 0249 (part 1): a new staff role for the institution's top head (founder,
-- chairman, director, trustee, secretary). Added on its own because a new enum
-- value can only be used once this is committed; 0249_management_role.sql uses it.
alter type public.staff_role add value if not exists 'management';
