-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Store" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "timeZone" TEXT NOT NULL DEFAULT 'America/New_York',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capabilities" TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Grant" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,

    CONSTRAINT "Grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "csrfToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "blockedUntil" TIMESTAMP(3),
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "MasterRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MasterRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Agreement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,
    "priceBasisQuantity" DECIMAL(24,6) NOT NULL,
    "priceBasisAmount" DECIMAL(24,6) NOT NULL,
    "currency" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Budget" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(24,6) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Operation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Operation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Store_tenantId_idx" ON "Store"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Store_tenantId_name_key" ON "Store"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Role_tenantId_name_key" ON "Role"("tenantId", "name");

-- CreateIndex
CREATE INDEX "Grant_tenantId_storeId_idx" ON "Grant"("tenantId", "storeId");

-- CreateIndex
CREATE UNIQUE INDEX "Grant_userId_storeId_roleId_key" ON "Grant"("userId", "storeId", "roleId");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "MasterRecord_tenantId_storeId_kind_id_idx" ON "MasterRecord"("tenantId", "storeId", "kind", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MasterRecord_tenantId_storeId_kind_code_key" ON "MasterRecord"("tenantId", "storeId", "kind", "code");

-- CreateIndex
CREATE INDEX "Agreement_tenantId_storeId_supplierId_itemId_validFrom_idx" ON "Agreement"("tenantId", "storeId", "supplierId", "itemId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "Budget_tenantId_storeId_month_key" ON "Budget"("tenantId", "storeId", "month");

-- CreateIndex
CREATE INDEX "AuditEvent_tenantId_storeId_createdAt_idx" ON "AuditEvent"("tenantId", "storeId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Operation_tenantId_actorId_key_key" ON "Operation"("tenantId", "actorId", "key");

-- CreateIndex
CREATE INDEX "Attachment_tenantId_storeId_idx" ON "Attachment"("tenantId", "storeId");

-- Defense in depth: tenant/store ownership is enforced in PostgreSQL as well.
ALTER TABLE "Store" ADD CONSTRAINT "Store_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id");
ALTER TABLE "Store" ADD CONSTRAINT "Store_tenant_id_key" UNIQUE ("tenantId","id");
ALTER TABLE "User" ADD CONSTRAINT "User_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id");
ALTER TABLE "User" ADD CONSTRAINT "User_tenant_id_key" UNIQUE ("tenantId","id");
ALTER TABLE "Role" ADD CONSTRAINT "Role_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id");
ALTER TABLE "Role" ADD CONSTRAINT "Role_tenant_id_key" UNIQUE ("tenantId","id");
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_user_fk" FOREIGN KEY ("tenantId","userId") REFERENCES "User"("tenantId","id");
ALTER TABLE "Grant" ADD CONSTRAINT "Grant_role_fk" FOREIGN KEY ("tenantId","roleId") REFERENCES "Role"("tenantId","id");
ALTER TABLE "Session" ADD CONSTRAINT "Session_user_fk" FOREIGN KEY ("userId") REFERENCES "User"("id");
ALTER TABLE "MasterRecord" ADD CONSTRAINT "Master_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "MasterRecord" ADD CONSTRAINT "Master_tenant_store_id_key" UNIQUE ("tenantId","storeId","id");
ALTER TABLE "MasterRecord" ADD CONSTRAINT "Master_json_object" CHECK (jsonb_typeof("data")='object');
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_supplier_fk" FOREIGN KEY ("tenantId","storeId","supplierId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_item_fk" FOREIGN KEY ("tenantId","storeId","itemId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_unit_fk" FOREIGN KEY ("tenantId","storeId","unitId") REFERENCES "MasterRecord"("tenantId","storeId","id");
ALTER TABLE "Agreement" ADD CONSTRAINT "Agreement_validity" CHECK ("validFrom"<="validTo" AND "priceBasisQuantity">0 AND "priceBasisAmount">0);
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_nonnegative" CHECK ("amount">=0);
ALTER TABLE "AuditEvent" ADD CONSTRAINT "Audit_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_store_fk" FOREIGN KEY ("tenantId","storeId") REFERENCES "Store"("tenantId","id");
