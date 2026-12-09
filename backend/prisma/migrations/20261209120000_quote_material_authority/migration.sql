-- Mission Phase B.1: quote material authority (DEC-B1-1 + the
-- approved Quote.materialCode addition). Deploy order: run this
-- migration BEFORE the code.
--
-- What this adds (one column, one FK, one index — nothing else):
--   * quotes.materialCode — the authoritative material of an
--     issued quote, recorded by the composing admin and
--     validated against the materials table at composition.
--     Acceptance copies it verbatim into the order item's
--     material column, which createPO reads for its material
--     demand (the gap Phase B flagged: quote acceptance never
--     populated that column, so quote-sourced orders reached
--     the supplier engine product-only).
--
-- Cardinality basis: a Quote is a one-product document. Its
-- request names a single product/design/quantity; its line
-- items are free-text cost lines carrying no product or
-- material identity; acceptance creates exactly one order
-- item. One material code is therefore the whole material
-- specification of the quote.
--
-- Legacy behaviour (the point of the nullable shape):
--   * NO default and NO backfill: every pre-existing quote row
--     reads NULL on this column by construction. NULL means
--     "no approved material recorded" — never a wildcard,
--     never an inferred value. The request configuration's
--     material vocabulary (editor strings, flow codes) is NOT
--     converted: no mapping is invented by this migration.
--   * A legacy ISSUED quote (NULL) accepts exactly as before
--     this change; its order item's material stays NULL and
--     its routing stays product-only, as today.
--   * The issuance gate the code adds runs only on the
--     DRAFT -> ISSUED transition: every draft — including a
--     legacy draft — must carry a valid recorded material
--     before it can be issued after this deploy. Already-
--     issued rows never re-enter that transition.
--
-- FK shape mirrors every existing Material FK in this schema
-- (vendor price tiers, supplier RFQs, vendor capabilities):
-- references materials(code), ON DELETE SET NULL,
-- ON UPDATE CASCADE. Deleting a material row therefore
-- clears the reference rather than blocking the delete —
-- the same convention the rest of the schema already lives
-- with.
--
-- PRE-DEPLOYMENT CHECKS: every statement is safe on legacy
-- rows — the column is nullable with no default, the index is
-- over the new column only, and the FK validates existing
-- values (all NULL at migration time, so nothing can fail
-- validation). No data-dependent statement exists here (no
-- partial index, no CHECK over existing data), so the
-- preflight hazards of earlier migrations do not arise.
-- Rollback is a compensating FORWARD migration dropping the
-- column and FK; values written between deploy and rollback
-- would be lost with the column.

-- AlterTable: the quote's authoritative material (Phase B.1).
ALTER TABLE "quotes" ADD COLUMN "materialCode" TEXT;

-- CreateIndex
CREATE INDEX "quotes_materialCode_idx" ON "quotes"("materialCode");

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_materialCode_fkey"
    FOREIGN KEY ("materialCode") REFERENCES "materials"("code") ON DELETE SET NULL ON UPDATE CASCADE;
