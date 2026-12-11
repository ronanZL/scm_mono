-- CreateTable
CREATE TABLE "PurchasePolicy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "taxInCost" BOOLEAN NOT NULL,
    "rounding" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchasePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "input" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "payable" DECIMAL(24,6) NOT NULL,
    "budget" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3),

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "returnedQuantity" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "remainingQuantity" DECIMAL(24,6) NOT NULL,
    "payable" DECIMAL(24,6) NOT NULL,
    "budget" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "returnedPayable" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "returnedBudget" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "returnedCost" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "attachmentId" TEXT,
    "details" JSONB NOT NULL,
    "payableDelta" DECIMAL(24,6) NOT NULL,
    "budgetDelta" DECIMAL(24,6) NOT NULL,
    "costDelta" DECIMAL(24,6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(24,6) NOT NULL,
    "originalId" TEXT,
    "attachmentId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseInvoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "amount" DECIMAL(24,6) NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseInvoiceLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(24,6) NOT NULL,

    CONSTRAINT "PurchaseInvoiceLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchasePolicy_storeId_key" ON "PurchasePolicy"("storeId");

-- CreateIndex
CREATE INDEX "Purchase_tenantId_storeId_id_idx" ON "Purchase"("tenantId", "storeId", "id");

-- CreateIndex
CREATE INDEX "PurchaseLine_tenantId_storeId_purchaseId_idx" ON "PurchaseLine"("tenantId", "storeId", "purchaseId");

-- CreateIndex
CREATE INDEX "PurchaseEvent_tenantId_storeId_purchaseId_idx" ON "PurchaseEvent"("tenantId", "storeId", "purchaseId");

-- CreateIndex
CREATE INDEX "StockMovement_tenantId_storeId_warehouseId_itemId_idx" ON "StockMovement"("tenantId", "storeId", "warehouseId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_eventId_lineId_key" ON "StockMovement"("eventId", "lineId");

-- CreateIndex
CREATE INDEX "PaymentRecord_tenantId_storeId_purchaseId_idx" ON "PaymentRecord"("tenantId", "storeId", "purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseInvoice_tenantId_storeId_supplierId_number_key" ON "PurchaseInvoice"("tenantId", "storeId", "supplierId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseInvoiceLink_purchaseId_invoiceId_key" ON "PurchaseInvoiceLink"("purchaseId", "invoiceId");

-- Preserve tenant/store isolation in SQL as well as application checks.
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_scope_key" UNIQUE ("tenantId","storeId","id");
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['PurchasePolicy','Purchase','PurchaseLine','PurchaseEvent','StockMovement','PaymentRecord','PurchaseInvoice','PurchaseInvoiceLink'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id")', t, t || '_store_fk');
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE ("tenantId","storeId","id")', t, t || '_scope_key');
  END LOOP;
  FOREACH t IN ARRAY ARRAY['PurchaseLine','PurchaseEvent','PaymentRecord','PurchaseInvoiceLink'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("tenantId","storeId","purchaseId") REFERENCES "Purchase"("tenantId","storeId","id")', t, t || '_purchase_fk');
  END LOOP;
  FOREACH t IN ARRAY ARRAY['PurchaseEvent','PaymentRecord','PurchaseInvoice'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("tenantId","storeId","attachmentId") REFERENCES "Attachment"("tenantId","storeId","id")', t, t || '_attachment_fk');
  END LOOP;
END $$;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplier_fk" FOREIGN KEY ("tenantId","storeId","supplierId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_warehouse_fk" FOREIGN KEY ("tenantId","storeId","warehouseId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_item_fk" FOREIGN KEY ("tenantId","storeId","itemId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_warehouse_fk" FOREIGN KEY ("tenantId","storeId","warehouseId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT "PurchaseInvoice_supplier_fk" FOREIGN KEY ("tenantId","storeId","supplierId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_event_fk" FOREIGN KEY ("tenantId","storeId","eventId") REFERENCES "PurchaseEvent"("tenantId","storeId","id");
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_line_fk" FOREIGN KEY ("tenantId","storeId","lineId") REFERENCES "PurchaseLine"("tenantId","storeId","id");
ALTER TABLE "PaymentRecord" ADD CONSTRAINT "PaymentRecord_original_fk" FOREIGN KEY ("tenantId","storeId","originalId") REFERENCES "PaymentRecord"("tenantId","storeId","id");
ALTER TABLE "PurchaseInvoiceLink" ADD CONSTRAINT "PurchaseInvoiceLink_invoice_fk" FOREIGN KEY ("tenantId","storeId","invoiceId") REFERENCES "PurchaseInvoice"("tenantId","storeId","id");
ALTER TABLE "PurchasePolicy" ADD CONSTRAINT "PurchasePolicy_rounding" CHECK ("rounding" IN ('HALF_UP','DOWN','UP','HALF_EVEN'));
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_values" CHECK ("status" IN ('DRAFT','POSTED','CANCELLED') AND "payable">=0 AND "budget">=0 AND "cost">=0 AND "version">0);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_values" CHECK ("quantity">0 AND "remainingQuantity">=0 AND "returnedQuantity">=0 AND "remainingQuantity"+"returnedQuantity"<="quantity" AND "payable">=0 AND "budget">=0 AND "cost">=0 AND "returnedPayable" BETWEEN 0 AND "payable" AND "returnedBudget" BETWEEN 0 AND "budget" AND "returnedCost" BETWEEN 0 AND "cost");
ALTER TABLE "PurchaseEvent" ADD CONSTRAINT "PurchaseEvent_values" CHECK (("kind"='RECEIPT' AND "payableDelta">=0 AND "budgetDelta">=0 AND "costDelta">=0) OR ("kind" IN ('RETURN','CANCEL') AND "payableDelta"<=0 AND "budgetDelta"<=0 AND "costDelta"<=0));
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_values" CHECK (("quantity">0 AND "cost">=0) OR ("quantity"<0 AND "cost"<=0));
ALTER TABLE "PaymentRecord" ADD CONSTRAINT "PaymentRecord_values" CHECK (("kind"='PAYMENT' AND "amount">0 AND "originalId" IS NULL) OR ("kind"='REFUND' AND "amount"<0 AND "originalId" IS NULL) OR ("kind"='CORRECTION' AND "amount"<>0 AND "originalId" IS NOT NULL));
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT "PurchaseInvoice_amount" CHECK ("amount">0);
ALTER TABLE "PurchaseInvoiceLink" ADD CONSTRAINT "PurchaseInvoiceLink_amount" CHECK ("amount">0);
