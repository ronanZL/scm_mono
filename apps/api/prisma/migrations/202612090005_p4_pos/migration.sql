-- CreateTable
CREATE TABLE "PosConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "externalStoreId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'LOCAL_CONTRACT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "cursor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosBatch" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "sourceBatchId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "raw" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "raw" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "orderId" TEXT,
    "resolution" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "sourceVersion" INTEGER NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "menuKey" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "preparedQuantity" DECIMAL(24,6),
    "consumedQuantity" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "gross" DECIMAL(24,6) NOT NULL,
    "discount" DECIMAL(24,6) NOT NULL,
    "refund" DECIMAL(24,6) NOT NULL,
    "tax" DECIMAL(24,6) NOT NULL,
    "tip" DECIMAL(24,6) NOT NULL,
    "recipe" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosBom" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "menuKey" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "components" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosBom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosConsumption" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "layerId" TEXT NOT NULL,
    "inventoryEntryId" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "returnedQuantity" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "returnedCost" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosConsumption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosMaterialReturn" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "consumptionId" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "disposition" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "cost" DECIMAL(24,6),
    "inventoryLayerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosMaterialReturn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PosConnection_tenantId_storeId_code_key" ON "PosConnection"("tenantId", "storeId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "PosBatch_connectionId_sourceBatchId_key" ON "PosBatch"("connectionId", "sourceBatchId");

-- CreateIndex
CREATE INDEX "PosEvent_tenantId_storeId_status_idx" ON "PosEvent"("tenantId", "storeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PosEvent_connectionId_externalId_key" ON "PosEvent"("connectionId", "externalId");

-- CreateIndex
CREATE INDEX "PosOrder_tenantId_storeId_businessDate_idx" ON "PosOrder"("tenantId", "storeId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "PosOrder_connectionId_externalId_key" ON "PosOrder"("connectionId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "PosLine_orderId_externalId_key" ON "PosLine"("orderId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "PosBom_connectionId_menuKey_revision_key" ON "PosBom"("connectionId", "menuKey", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "PosConsumption_inventoryEntryId_key" ON "PosConsumption"("inventoryEntryId");

-- CreateIndex
CREATE INDEX "PosConsumption_tenantId_storeId_lineId_idx" ON "PosConsumption"("tenantId", "storeId", "lineId");

ALTER TABLE "PosLine" ADD CONSTRAINT "PosLine_values" CHECK ("quantity">=0 AND "preparedQuantity">=0 AND "consumedQuantity">=0 AND "gross">=0 AND "discount">=0 AND "refund">=0 AND "discount"+"refund"<="gross" AND "tax">=0 AND "tip">=0);
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_values" CHECK ("quantity">0 AND "cost">=0 AND "returnedQuantity" BETWEEN 0 AND "quantity" AND "returnedCost" BETWEEN 0 AND "cost");
ALTER TABLE "PosMaterialReturn" ADD CONSTRAINT "PosMaterialReturn_values" CHECK ("quantity">0 AND ("cost" IS NULL OR "cost">=0) AND "status" IN ('DRAFT','APPROVED') AND "disposition" IN ('USABLE','UNUSABLE') AND "version">0);
ALTER TABLE "PosConnection" ADD CONSTRAINT "PosConnection_mode" CHECK ("mode"='LOCAL_CONTRACT' AND "version">0);
ALTER TABLE "PosOrder" ADD CONSTRAINT "PosOrder_values" CHECK ("sourceVersion">0 AND "status" IN ('OPEN','COMPLETED','CANCELLED'));
ALTER TABLE "PosConnection" ADD CONSTRAINT "PosConnection_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosConnection" ADD CONSTRAINT "PosConnection_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosBatch" ADD CONSTRAINT "PosBatch_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosBatch" ADD CONSTRAINT "PosBatch_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosEvent" ADD CONSTRAINT "PosEvent_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosEvent" ADD CONSTRAINT "PosEvent_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosOrder" ADD CONSTRAINT "PosOrder_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosOrder" ADD CONSTRAINT "PosOrder_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosLine" ADD CONSTRAINT "PosLine_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosLine" ADD CONSTRAINT "PosLine_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosBom" ADD CONSTRAINT "PosBom_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosBom" ADD CONSTRAINT "PosBom_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosMaterialReturn" ADD CONSTRAINT "PosMaterialReturn_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PosMaterialReturn" ADD CONSTRAINT "PosMaterialReturn_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosBatch" ADD CONSTRAINT "PosBatch_connectionId_fk" FOREIGN KEY ("tenantId","storeId","connectionId") REFERENCES "PosConnection"("tenantId","storeId","id");
ALTER TABLE "PosEvent" ADD CONSTRAINT "PosEvent_connectionId_fk" FOREIGN KEY ("tenantId","storeId","connectionId") REFERENCES "PosConnection"("tenantId","storeId","id");
ALTER TABLE "PosEvent" ADD CONSTRAINT "PosEvent_batchId_fk" FOREIGN KEY ("tenantId","storeId","batchId") REFERENCES "PosBatch"("tenantId","storeId","id");
ALTER TABLE "PosOrder" ADD CONSTRAINT "PosOrder_connectionId_fk" FOREIGN KEY ("tenantId","storeId","connectionId") REFERENCES "PosConnection"("tenantId","storeId","id");
ALTER TABLE "PosOrder" ADD CONSTRAINT "PosOrder_eventId_fk" FOREIGN KEY ("tenantId","storeId","eventId") REFERENCES "PosEvent"("tenantId","storeId","id");
ALTER TABLE "PosLine" ADD CONSTRAINT "PosLine_orderId_fk" FOREIGN KEY ("tenantId","storeId","orderId") REFERENCES "PosOrder"("tenantId","storeId","id");
ALTER TABLE "PosBom" ADD CONSTRAINT "PosBom_connectionId_fk" FOREIGN KEY ("tenantId","storeId","connectionId") REFERENCES "PosConnection"("tenantId","storeId","id");
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_lineId_fk" FOREIGN KEY ("tenantId","storeId","lineId") REFERENCES "PosLine"("tenantId","storeId","id");
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_eventId_fk" FOREIGN KEY ("tenantId","storeId","eventId") REFERENCES "PosEvent"("tenantId","storeId","id");
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_layerId_fk" FOREIGN KEY ("tenantId","storeId","layerId") REFERENCES "InventoryLayer"("tenantId","storeId","id");
ALTER TABLE "PosConsumption" ADD CONSTRAINT "PosConsumption_inventoryEntryId_fk" FOREIGN KEY ("tenantId","storeId","inventoryEntryId") REFERENCES "InventoryEntry"("tenantId","storeId","id");
ALTER TABLE "PosMaterialReturn" ADD CONSTRAINT "PosMaterialReturn_consumptionId_fk" FOREIGN KEY ("tenantId","storeId","consumptionId") REFERENCES "PosConsumption"("tenantId","storeId","id");
ALTER TABLE "PosMaterialReturn" ADD CONSTRAINT "PosMaterialReturn_attachmentId_fk" FOREIGN KEY ("tenantId","storeId","attachmentId") REFERENCES "Attachment"("tenantId","storeId","id");
ALTER TABLE "PosMaterialReturn" ADD CONSTRAINT "PosMaterialReturn_inventoryLayerId_fk" FOREIGN KEY ("tenantId","storeId","inventoryLayerId") REFERENCES "InventoryLayer"("tenantId","storeId","id");
