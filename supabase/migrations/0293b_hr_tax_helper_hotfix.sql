-- Hotfix (Fable round 2, H1): hr._tax_deductions is an internal SECURITY DEFINER helper that
-- 0282b recreated with PUBLIC execute; it returned anyone's declaration items. Only the
-- definer functions that call it need it.
revoke execute on function hr._tax_deductions(uuid, bigint, date, text, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
