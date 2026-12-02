-- Audit actions for admin design review decisions. Deploy order: run BEFORE the code
-- (writing the audit row needs the enum values). Not applied anywhere by the author.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DESIGN_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DESIGN_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DESIGN_CHANGES_REQUESTED';
