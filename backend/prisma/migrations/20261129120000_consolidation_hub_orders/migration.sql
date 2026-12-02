-- Order-to-hub link (Fix 4). Additive only: two new tables, no existing table is altered.
CREATE TABLE "consolidation_hub_orders" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "hubId" TEXT NOT NULL,
    "linkedBy" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'ADMIN',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consolidation_hub_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "consolidation_hub_orders_reason_nonempty" CHECK (length(btrim("reason")) > 0)
);

CREATE TABLE "consolidation_link_quarantine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "hubIds" TEXT[],
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "consolidation_link_quarantine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "consolidation_hub_orders_orderId_key" ON "consolidation_hub_orders"("orderId");
CREATE INDEX "consolidation_hub_orders_hubId_idx" ON "consolidation_hub_orders"("hubId");
CREATE UNIQUE INDEX "consolidation_link_quarantine_orderId_key" ON "consolidation_link_quarantine"("orderId");

ALTER TABLE "consolidation_hub_orders" ADD CONSTRAINT "consolidation_hub_order_order_fk" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "consolidation_hub_orders" ADD CONSTRAINT "consolidation_hub_order_hub_fk" FOREIGN KEY ("hubId") REFERENCES "consolidation_hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "consolidation_hub_orders" ADD CONSTRAINT "consolidation_hub_order_actor_fk" FOREIGN KEY ("linkedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "consolidation_link_quarantine" ADD CONSTRAINT "consolidation_link_quarantine_order_fk" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
