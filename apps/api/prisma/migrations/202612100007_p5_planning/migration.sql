-- CreateTable
CREATE TABLE "ForecastRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "output" JSONB NOT NULL,
    "inputHash" TEXT NOT NULL,
    "modelDigest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ForecastRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningPolicy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "input" JSONB NOT NULL,

    CONSTRAINT "PlanningPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningInbound" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "expectedDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanningInbound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningSuggestion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "input" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "confirmation" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanningSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ForecastRun_tenantId_storeId_sourceKey_key" ON "ForecastRun"("tenantId", "storeId", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningPolicy_tenantId_storeId_warehouseId_itemId_key" ON "PlanningPolicy"("tenantId", "storeId", "warehouseId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningInbound_tenantId_storeId_sourceType_sourceId_key" ON "PlanningInbound"("tenantId", "storeId", "sourceType", "sourceId");
ALTER TABLE "ForecastRun" ADD CONSTRAINT "ForecastRun_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "ForecastRun" ADD CONSTRAINT "ForecastRun_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PlanningPolicy" ADD CONSTRAINT "PlanningPolicy_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PlanningPolicy" ADD CONSTRAINT "PlanningPolicy_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PlanningInbound" ADD CONSTRAINT "PlanningInbound_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PlanningInbound" ADD CONSTRAINT "PlanningInbound_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PlanningSuggestion" ADD CONSTRAINT "PlanningSuggestion_scope_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "PlanningSuggestion" ADD CONSTRAINT "PlanningSuggestion_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PlanningPolicy" ADD CONSTRAINT "PlanningPolicy_warehouseId_fk" FOREIGN KEY ("tenantId","storeId","warehouseId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "PlanningPolicy" ADD CONSTRAINT "PlanningPolicy_itemId_fk" FOREIGN KEY ("tenantId","storeId","itemId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "PlanningInbound" ADD CONSTRAINT "PlanningInbound_attachment_fk" FOREIGN KEY ("tenantId","storeId","attachmentId") REFERENCES "Attachment"("tenantId","storeId","id");
