-- CreateTable
CREATE TABLE "PosRefund" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "externalLineId" TEXT NOT NULL,
    "amount" DECIMAL(24,6) NOT NULL,
    "sourceVersion" INTEGER NOT NULL,
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PosRefund_tenantId_storeId_orderId_idx" ON "PosRefund"("tenantId", "storeId", "orderId");
ALTER TABLE "PosRefund" ADD CONSTRAINT "PosRefund_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "PosRefund" ADD CONSTRAINT "PosRefund_connection_fk" FOREIGN KEY ("tenantId","storeId","connectionId") REFERENCES "PosConnection"("tenantId","storeId","id");
ALTER TABLE "PosRefund" ADD CONSTRAINT "PosRefund_order_fk" FOREIGN KEY ("tenantId","storeId","orderId") REFERENCES "PosOrder"("tenantId","storeId","id");
ALTER TABLE "PosRefund" ADD CONSTRAINT "PosRefund_event_fk" FOREIGN KEY ("tenantId","storeId","eventId") REFERENCES "PosEvent"("tenantId","storeId","id");
ALTER TABLE "PosRefund" ADD CONSTRAINT "PosRefund_values" CHECK ("amount">=0 AND "sourceVersion">0);

-- CreateIndex
CREATE UNIQUE INDEX "PosRefund_connectionId_externalId_key" ON "PosRefund"("connectionId", "externalId");
