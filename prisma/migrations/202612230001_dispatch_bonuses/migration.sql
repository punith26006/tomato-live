ALTER TABLE "Offer" ADD COLUMN "batchPlan" JSONB;

CREATE INDEX order_waiting_for_dispatch ON "Order" ("readyAt", id)
  WHERE status = 'READY' AND "riderId" IS NULL AND "paidAt" IS NOT NULL;
