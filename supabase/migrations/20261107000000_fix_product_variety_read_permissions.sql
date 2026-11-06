BEGIN;

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.admin_users FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.admin_users TO authenticated;

DROP POLICY IF EXISTS admin_users_read_own_membership ON public.admin_users;
CREATE POLICY admin_users_read_own_membership
ON public.admin_users
FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS admin_users_authenticated_own_row_guard ON public.admin_users;
CREATE POLICY admin_users_authenticated_own_row_guard
ON public.admin_users
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS admin_users_anon_no_access ON public.admin_users;
CREATE POLICY admin_users_anon_no_access
ON public.admin_users
AS RESTRICTIVE
FOR SELECT
TO anon
USING (false);

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.product_variants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_variants TO anon, authenticated;

ALTER TABLE public.product_purchase_units ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.product_purchase_units FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_purchase_units TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
