-- Recover a soft-deleted product by id.
-- Usage:
--   psql "$DATABASE_URL" -v product_id='YOUR_PRODUCT_ID' -f scripts/db-recover-soft-deleted-product.sql

UPDATE products
SET deleted_at = NULL,
    active = TRUE,
    updated_at = NOW()
WHERE id = :'product_id'
  AND deleted_at IS NOT NULL;
