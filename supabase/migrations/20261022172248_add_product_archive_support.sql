BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.products'::regclass
      AND attname = 'is_archived'
      AND attnum > 0
      AND NOT attisdropped
  ) THEN
    ALTER TABLE public.products
      ADD COLUMN is_archived boolean NOT NULL DEFAULT false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute AS a
    LEFT JOIN pg_catalog.pg_attrdef AS d
      ON d.adrelid = a.attrelid
     AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.products'::regclass
      AND a.attname = 'is_archived'
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND a.atttypid = 'boolean'::regtype
      AND a.attnotnull
      AND a.attgenerated = ''
      AND pg_catalog.pg_get_expr(d.adbin, d.adrelid) = 'false'
  ) THEN
    RAISE EXCEPTION
      'public.products.is_archived has an incompatible definition';
  END IF;
END
$$;

COMMIT;