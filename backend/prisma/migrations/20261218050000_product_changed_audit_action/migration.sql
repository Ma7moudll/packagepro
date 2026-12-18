-- P0 admin product CRUD: audit action for product create/update/
-- publish/unpublish (details.operation distinguishes them).
-- File only; not applied to any database without separate approval.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRODUCT_CHANGED';
