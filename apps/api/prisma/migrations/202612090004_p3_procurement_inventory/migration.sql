-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "budgetMonth" TEXT,
ADD COLUMN     "orderId" TEXT;

-- CreateTable
CREATE TABLE "ProcurementConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "requireOrder" BOOLEAN NOT NULL,
    "requireRequest" BOOLEAN NOT NULL,
    "autoReceive" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ProcurementConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "input" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "requestId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "businessDate" DATE NOT NULL,
    "budgetMonth" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reserved" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementOrderLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "received" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "released" DECIMAL(24,6) NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "ProcurementOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderBudgetEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "purchaseId" TEXT,
    "kind" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "reservedDelta" DECIMAL(24,6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderBudgetEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementShipment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "purchaseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementShipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryLayer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "purchaseLineId" TEXT,
    "sourceLayerId" TEXT,
    "documentId" TEXT,
    "quantity" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "remaining" DECIMAL(24,6) NOT NULL,
    "remainingCost" DECIMAL(24,6) NOT NULL,
    "batchCode" TEXT,
    "expiresAt" DATE,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryLayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "targetStoreId" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "businessDate" DATE NOT NULL,
    "input" JSONB NOT NULL,
    "resolution" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3),

    CONSTRAINT "InventoryDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "layerId" TEXT NOT NULL,
    "documentId" TEXT,
    "sourceEventId" TEXT,
    "action" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "businessDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryTransit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "targetStoreId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "sourceLayerId" TEXT NOT NULL,
    "targetItemId" TEXT NOT NULL,
    "targetWarehouseId" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "remaining" DECIMAL(24,6) NOT NULL,
    "remainingCost" DECIMAL(24,6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "InventoryTransit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransitEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "transitId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" DECIMAL(24,6) NOT NULL,
    "cost" DECIMAL(24,6) NOT NULL,
    "actorId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransitEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementConfig_storeId_key" ON "ProcurementConfig"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementOrder_requestId_key" ON "ProcurementOrder"("requestId");

-- CreateIndex
CREATE INDEX "ProcurementOrder_tenantId_storeId_budgetMonth_idx" ON "ProcurementOrder"("tenantId", "storeId", "budgetMonth");

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementOrderLine_orderId_position_key" ON "ProcurementOrderLine"("orderId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementShipment_purchaseId_key" ON "ProcurementShipment"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementShipment_tenantId_storeId_externalId_key" ON "ProcurementShipment"("tenantId", "storeId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryLayer_purchaseLineId_key" ON "InventoryLayer"("purchaseLineId");

-- CreateIndex
CREATE INDEX "InventoryLayer_tenantId_storeId_warehouseId_itemId_acquired_idx" ON "InventoryLayer"("tenantId", "storeId", "warehouseId", "itemId", "acquiredAt");

-- CreateIndex
CREATE INDEX "InventoryDocument_tenantId_storeId_id_idx" ON "InventoryDocument"("tenantId", "storeId", "id");

-- CreateIndex
CREATE INDEX "InventoryEntry_tenantId_storeId_warehouseId_itemId_idx" ON "InventoryEntry"("tenantId", "storeId", "warehouseId", "itemId");

-- CreateIndex
CREATE INDEX "InventoryTransit_tenantId_targetStoreId_idx" ON "InventoryTransit"("tenantId", "targetStoreId");

ALTER TABLE "ProcurementConfig" ADD CONSTRAINT "ProcurementConfig_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "ProcurementConfig" ADD CONSTRAINT "ProcurementConfig_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "ProcurementConfig" ADD CONSTRAINT "ProcurementConfig_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "ProcurementOrder" ADD CONSTRAINT "ProcurementOrder_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "ProcurementOrder" ADD CONSTRAINT "ProcurementOrder_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "ProcurementOrder" ADD CONSTRAINT "ProcurementOrder_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "ProcurementOrderLine" ADD CONSTRAINT "ProcurementOrderLine_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "ProcurementOrderLine" ADD CONSTRAINT "ProcurementOrderLine_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "ProcurementOrderLine" ADD CONSTRAINT "ProcurementOrderLine_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "OrderBudgetEvent" ADD CONSTRAINT "OrderBudgetEvent_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "OrderBudgetEvent" ADD CONSTRAINT "OrderBudgetEvent_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "OrderBudgetEvent" ADD CONSTRAINT "OrderBudgetEvent_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "ProcurementShipment" ADD CONSTRAINT "ProcurementShipment_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "ProcurementShipment" ADD CONSTRAINT "ProcurementShipment_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "ProcurementShipment" ADD CONSTRAINT "ProcurementShipment_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "InventoryLayer" ADD CONSTRAINT "InventoryLayer_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "InventoryLayer_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "InventoryLayer_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "InventoryDocument" ADD CONSTRAINT "InventoryDocument_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "InventoryDocument" ADD CONSTRAINT "InventoryDocument_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "InventoryDocument" ADD CONSTRAINT "InventoryDocument_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_tenant_key" UNIQUE ("tenantId","id");

ALTER TABLE "InventoryTransit" ADD CONSTRAINT "InventoryTransit_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "InventoryTransit_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "InventoryTransit_tenant_key" UNIQUE ("tenantId","id");
ALTER TABLE "ProcurementOrderLine" ADD CONSTRAINT "ProcurementOrderLine_order_fk" FOREIGN KEY ("tenantId","storeId","orderId") REFERENCES "ProcurementOrder"("tenantId","storeId","id") ;
ALTER TABLE "OrderBudgetEvent" ADD CONSTRAINT "OrderBudgetEvent_order_fk" FOREIGN KEY ("tenantId","storeId","orderId") REFERENCES "ProcurementOrder"("tenantId","storeId","id") ;
ALTER TABLE "ProcurementShipment" ADD CONSTRAINT "ProcurementShipment_order_fk" FOREIGN KEY ("tenantId","storeId","orderId") REFERENCES "ProcurementOrder"("tenantId","storeId","id") ;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_order_fk" FOREIGN KEY ("tenantId","storeId","orderId") REFERENCES "ProcurementOrder"("tenantId","storeId","id") ;
ALTER TABLE "ProcurementOrder" ADD CONSTRAINT "Order_request_fk" FOREIGN KEY ("tenantId","storeId","requestId") REFERENCES "ProcurementRequest"("tenantId","storeId","id") ;
ALTER TABLE "OrderBudgetEvent" ADD CONSTRAINT "OrderBudgetEvent_purchase_fk" FOREIGN KEY ("tenantId","storeId","purchaseId") REFERENCES "Purchase"("tenantId","storeId","id") ;
ALTER TABLE "ProcurementShipment" ADD CONSTRAINT "ProcurementShipment_purchase_fk" FOREIGN KEY ("tenantId","storeId","purchaseId") REFERENCES "Purchase"("tenantId","storeId","id") ;
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "InventoryLayer_item_fk" FOREIGN KEY ("tenantId","storeId","itemId") REFERENCES "MasterRecord"("tenantId","storeId","id") ;
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "InventoryLayer_warehouse_fk" FOREIGN KEY ("tenantId","storeId","warehouseId") REFERENCES "MasterRecord"("tenantId","storeId","id") ;
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "InventoryLayer_document_fk" FOREIGN KEY ("tenantId","documentId") REFERENCES "InventoryDocument"("tenantId","id") ;
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_item_fk" FOREIGN KEY ("tenantId","storeId","itemId") REFERENCES "MasterRecord"("tenantId","storeId","id") ;
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_warehouse_fk" FOREIGN KEY ("tenantId","storeId","warehouseId") REFERENCES "MasterRecord"("tenantId","storeId","id") ;
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_document_fk" FOREIGN KEY ("tenantId","documentId") REFERENCES "InventoryDocument"("tenantId","id") ;
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "Layer_purchase_fk" FOREIGN KEY ("tenantId","storeId","purchaseLineId") REFERENCES "PurchaseLine"("tenantId","storeId","id") ;
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "Layer_source_fk" FOREIGN KEY ("tenantId","sourceLayerId") REFERENCES "InventoryLayer"("tenantId","id") ;
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "Entry_layer_fk" FOREIGN KEY ("tenantId","storeId","layerId") REFERENCES "InventoryLayer"("tenantId","storeId","id") ;
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "Entry_purchase_event_fk" FOREIGN KEY ("tenantId","storeId","sourceEventId") REFERENCES "PurchaseEvent"("tenantId","storeId","id") ;
ALTER TABLE "InventoryDocument" ADD CONSTRAINT "Document_target_fk" FOREIGN KEY ("tenantId","targetStoreId") REFERENCES "Store"("tenantId","id") ;
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "Transit_target_fk" FOREIGN KEY ("tenantId","targetStoreId") REFERENCES "Store"("tenantId","id") ;
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "Transit_source_fk" FOREIGN KEY ("tenantId","storeId","sourceLayerId") REFERENCES "InventoryLayer"("tenantId","storeId","id") ;
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "Transit_document_fk" FOREIGN KEY ("tenantId","storeId","documentId") REFERENCES "InventoryDocument"("tenantId","storeId","id") ;
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "Transit_item_fk" FOREIGN KEY ("tenantId","targetStoreId","targetItemId") REFERENCES "MasterRecord"("tenantId","storeId","id") ;
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "Transit_warehouse_fk" FOREIGN KEY ("tenantId","targetStoreId","targetWarehouseId") REFERENCES "MasterRecord"("tenantId","storeId","id") ;
ALTER TABLE "TransitEvent" ADD CONSTRAINT "TransitEvent_source_fk" FOREIGN KEY ("tenantId","transitId") REFERENCES "InventoryTransit"("tenantId","id") ;
ALTER TABLE "TransitEvent" ADD CONSTRAINT "TransitEvent_actor_fk" FOREIGN KEY ("tenantId","actorId") REFERENCES "User"("tenantId","id") ;

ALTER TABLE "ProcurementOrder" ADD CONSTRAINT "Order_values" CHECK ("reserved">=0 AND "version">0 AND "status" IN ('DRAFT','APPROVED','CLOSED','CANCELLED'));
ALTER TABLE "ProcurementOrderLine" ADD CONSTRAINT "OrderLine_values" CHECK ("quantity">0 AND "received" BETWEEN 0 AND "quantity" AND "released">=0);
ALTER TABLE "InventoryLayer" ADD CONSTRAINT "Layer_values" CHECK ("quantity">0 AND "remaining" BETWEEN 0 AND "quantity" AND "cost">=0 AND "remainingCost">=0 AND ("remaining">0 OR "remainingCost"=0));
ALTER TABLE "InventoryTransit" ADD CONSTRAINT "Transit_values" CHECK ("quantity">0 AND "remaining" BETWEEN 0 AND "quantity" AND "cost">=0 AND "remainingCost" BETWEEN 0 AND "cost" AND ("remaining">0 OR "remainingCost"=0));
ALTER TABLE "TransitEvent" ADD CONSTRAINT "TransitEvent_values" CHECK ("quantity">0 AND "cost">=0 AND "kind" IN ('RECEIVE','RETURN','WRITE_OFF'));
ALTER TABLE "InventoryDocument" ADD CONSTRAINT "InventoryDocument_values" CHECK ("kind" IN ('OPENING','COUNT','ISSUE','LOSS','MOVE','TRANSFER','ADJUST') AND "status" IN ('DRAFT','POSTED','BLOCKED','RESOLVED','REVERSED') AND "version">0);
ALTER TABLE "ProcurementConfig" ADD CONSTRAINT "Config_path" CHECK (NOT "requireRequest" OR "requireOrder");
-- Additive migration: each P2 source layer and historical movement is copied once.
INSERT INTO "InventoryLayer" ("id","tenantId","storeId","warehouseId","itemId","purchaseLineId","quantity","cost","remaining","remainingCost","acquiredAt","createdAt") SELECT "id","tenantId","storeId","warehouseId","itemId","id","quantity","cost","remainingQuantity","cost"-"returnedCost","createdAt","createdAt" FROM "PurchaseLine";
INSERT INTO "InventoryEntry" ("id","tenantId","storeId","warehouseId","itemId","layerId","sourceEventId","action","quantity","cost","businessDate","createdAt") SELECT m."id",m."tenantId",m."storeId",m."warehouseId",m."itemId",m."lineId",m."eventId",'PURCHASE_'||e."kind",m."quantity",m."cost",e."businessDate",m."createdAt" FROM "StockMovement" m JOIN "PurchaseEvent" e ON e."id"=m."eventId";
