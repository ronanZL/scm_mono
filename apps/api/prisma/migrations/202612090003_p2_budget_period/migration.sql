ALTER TABLE "PurchaseEvent" ADD COLUMN "budgetMonth" TEXT;
UPDATE "PurchaseEvent" e SET "budgetMonth"=to_char(p."businessDate",'YYYY-MM') FROM "Purchase" p WHERE p."id"=e."purchaseId";
ALTER TABLE "PurchaseEvent" ALTER COLUMN "budgetMonth" SET NOT NULL;
ALTER TABLE "PurchaseEvent" ADD CONSTRAINT "PurchaseEvent_budget_month" CHECK ("budgetMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
CREATE INDEX "PurchaseEvent_budget_period_idx" ON "PurchaseEvent" ("tenantId","storeId","budgetMonth");
