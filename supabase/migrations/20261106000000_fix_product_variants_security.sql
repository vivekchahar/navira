BEGIN;

REVOKE ALL PRIVILEGES
ON TABLE public.product_variants
FROM anon, authenticated;

GRANT SELECT
ON TABLE public.product_variants
TO anon, authenticated;

DROP POLICY IF EXISTS buyers_can_read_visible_variants
ON public.product_variants;

CREATE POLICY buyers_can_read_visible_variants
ON public.product_variants
FOR SELECT
TO anon, authenticated
USING (
  is_archived = false
  AND is_available = true
  AND EXISTS (
    SELECT 1
    FROM public.products parent
    WHERE parent.id = product_variants.product_id
      AND parent.is_available = true
      AND parent.is_archived = false
  )
);

DROP POLICY IF EXISTS admins_can_read_all_variants
ON public.product_variants;

CREATE POLICY admins_can_read_all_variants
ON public.product_variants
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.admin_users admins
    WHERE admins.user_id = auth.uid()
  )
);

COMMIT;

NOTIFY pgrst, 'reload schema';
