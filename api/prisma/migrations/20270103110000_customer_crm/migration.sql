-- CreateEnum
CREATE TYPE "CustomerStage" AS ENUM ('NEW', 'ACTIVE', 'FOLLOW_UP', 'PASSIVE');

-- CreateEnum
CREATE TYPE "CustomerPaymentMethod" AS ENUM ('CASH', 'CREDIT_CARD', 'HAVALE', 'EFT');

-- CreateEnum
CREATE TYPE "DeviceEar" AS ENUM ('LEFT', 'RIGHT', 'BOTH');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('TRIAL', 'SOLD', 'IN_SERVICE', 'DELIVERED', 'RETURNED');

-- CreateEnum
CREATE TYPE "FollowUpKind" AS ENUM ('FIRST_MEETING', 'DEVICE_TRIAL', 'DEVICE_DELIVERY', 'CHECKUP', 'MAINTENANCE', 'SERVICE', 'WARRANTY', 'SATISFACTION', 'PAYMENT', 'VISIT', 'OTHER');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('OPEN', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED');

-- AlterTable
-- Numbered by age, so the first customer is MUS-00001.
ALTER TABLE "users" ADD COLUMN "customerNumber" INTEGER;
UPDATE "users" u SET "customerNumber" = n.row
FROM (SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS row FROM "users") n
WHERE n."id" = u."id";
CREATE SEQUENCE "users_customerNumber_seq" AS INTEGER OWNED BY "users"."customerNumber";
SELECT setval('"users_customerNumber_seq"', (SELECT COALESCE(max("customerNumber"), 0) + 1 FROM "users"), false);
ALTER TABLE "users"
  ALTER COLUMN "customerNumber" SET DEFAULT nextval('"users_customerNumber_seq"'),
  ALTER COLUMN "customerNumber" SET NOT NULL;

-- AlterTable
ALTER TABLE "account_transactions"
  ADD COLUMN "date" DATE,
  ADD COLUMN "dueDate" DATE,
  ADD COLUMN "sequence" INTEGER;
UPDATE "account_transactions" t SET "sequence" = n.row
FROM (SELECT "id", row_number() OVER (ORDER BY "createdAt", ctid) AS row FROM "account_transactions") n
WHERE n."id" = t."id";
CREATE SEQUENCE "account_transactions_sequence_seq" AS INTEGER OWNED BY "account_transactions"."sequence";
SELECT setval('"account_transactions_sequence_seq"', (SELECT COALESCE(max("sequence"), 0) + 1 FROM "account_transactions"), false);
ALTER TABLE "account_transactions"
  ALTER COLUMN "sequence" SET DEFAULT nextval('"account_transactions_sequence_seq"'),
  ALTER COLUMN "sequence" SET NOT NULL;

-- CreateTable
CREATE TABLE "customer_profiles" (
    "customerId" UUID NOT NULL,
    "secondPhone" TEXT,
    "birthDate" DATE,
    "description" TEXT,
    "source" TEXT,
    "stage" "CustomerStage" NOT NULL DEFAULT 'NEW',
    "ownerId" UUID,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allowCredit" BOOLEAN NOT NULL DEFAULT false,
    "creditLimit" DECIMAL(12,2),
    "paymentTermDays" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "archivedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "customer_payments" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "customerId" UUID NOT NULL,
    "paymentDate" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "CustomerPaymentMethod" NOT NULL,
    "description" TEXT,
    "registerId" UUID,
    "requestId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedById" UUID,
    "reversedAt" TIMESTAMP(3),
    "reverseReason" TEXT,

    CONSTRAINT "customer_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_payment_allocations" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "debtId" UUID NOT NULL,
    "installmentId" UUID,
    "amount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "customer_payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_installments" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "debtId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "customer_installments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_devices" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "brand" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "serialNumber" TEXT,
    "ear" "DeviceEar" NOT NULL,
    "status" "DeviceStatus" NOT NULL,
    "soldAt" DATE,
    "warrantyStart" DATE,
    "warrantyEnd" DATE,
    "price" DECIMAL(12,2),
    "posSaleId" UUID,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_follow_ups" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "kind" "FollowUpKind" NOT NULL,
    "status" "FollowUpStatus" NOT NULL DEFAULT 'OPEN',
    "appointment" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "assigneeId" UUID,
    "description" TEXT,
    "result" TEXT,
    "autoKey" TEXT,
    "previousId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "customer_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_notes" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_documents" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "customer_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_consents" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "customerId" UUID NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "commercial" BOOLEAN NOT NULL,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_templates" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "commercial" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_logs" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "phone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "commercial" BOOLEAN NOT NULL,
    "templateId" UUID,
    "status" "MessageStatus" NOT NULL DEFAULT 'PENDING',
    "sendAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimedAt" TIMESTAMP(3),
    "provider" TEXT,
    "providerMessageId" TEXT,
    "error" TEXT,
    "requestKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "message_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "businessName" TEXT NOT NULL DEFAULT 'Anamur Medikal',
    "autoTasks" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "crm_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_profiles_stage_idx" ON "customer_profiles"("stage");

-- CreateIndex
CREATE INDEX "customer_profiles_ownerId_idx" ON "customer_profiles"("ownerId");

-- CreateIndex
CREATE INDEX "customer_profiles_archivedAt_idx" ON "customer_profiles"("archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "customer_payments_number_key" ON "customer_payments"("number");

-- CreateIndex
CREATE UNIQUE INDEX "customer_payments_requestId_key" ON "customer_payments"("requestId");

-- CreateIndex
CREATE INDEX "customer_payments_customerId_idx" ON "customer_payments"("customerId");

-- CreateIndex
CREATE INDEX "customer_payments_paymentDate_idx" ON "customer_payments"("paymentDate");

-- CreateIndex
CREATE INDEX "customer_payment_allocations_paymentId_idx" ON "customer_payment_allocations"("paymentId");

-- CreateIndex
CREATE INDEX "customer_payment_allocations_debtId_idx" ON "customer_payment_allocations"("debtId");

-- CreateIndex
CREATE INDEX "customer_payment_allocations_installmentId_idx" ON "customer_payment_allocations"("installmentId");

-- CreateIndex
CREATE INDEX "customer_installments_customerId_idx" ON "customer_installments"("customerId");

-- CreateIndex
CREATE INDEX "customer_installments_debtId_idx" ON "customer_installments"("debtId");

-- CreateIndex
CREATE INDEX "customer_installments_dueDate_idx" ON "customer_installments"("dueDate");

-- CreateIndex
CREATE INDEX "customer_devices_customerId_idx" ON "customer_devices"("customerId");

-- CreateIndex
CREATE INDEX "customer_devices_status_idx" ON "customer_devices"("status");

-- CreateIndex
CREATE INDEX "customer_devices_warrantyEnd_idx" ON "customer_devices"("warrantyEnd");

-- CreateIndex
CREATE INDEX "customer_devices_serialNumber_idx" ON "customer_devices"("serialNumber");

-- CreateIndex
CREATE UNIQUE INDEX "customer_follow_ups_autoKey_key" ON "customer_follow_ups"("autoKey");

-- CreateIndex
CREATE UNIQUE INDEX "customer_follow_ups_previousId_key" ON "customer_follow_ups"("previousId");

-- CreateIndex
CREATE INDEX "customer_follow_ups_customerId_idx" ON "customer_follow_ups"("customerId");

-- CreateIndex
CREATE INDEX "customer_follow_ups_status_dueAt_idx" ON "customer_follow_ups"("status", "dueAt");

-- CreateIndex
CREATE INDEX "customer_follow_ups_assigneeId_idx" ON "customer_follow_ups"("assigneeId");

-- CreateIndex
CREATE INDEX "customer_notes_customerId_createdAt_idx" ON "customer_notes"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "customer_documents_customerId_idx" ON "customer_documents"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_consents_sequence_key" ON "customer_consents"("sequence");

-- CreateIndex
CREATE INDEX "customer_consents_customerId_channel_sequence_idx" ON "customer_consents"("customerId", "channel", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "message_templates_name_key" ON "message_templates"("name");

-- CreateIndex
CREATE UNIQUE INDEX "message_logs_requestKey_key" ON "message_logs"("requestKey");

-- CreateIndex
CREATE INDEX "message_logs_customerId_createdAt_idx" ON "message_logs"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "message_logs_status_sendAt_idx" ON "message_logs"("status", "sendAt");

-- CreateIndex
CREATE UNIQUE INDEX "users_customerNumber_key" ON "users"("customerNumber");

-- CreateIndex
CREATE UNIQUE INDEX "account_transactions_sequence_key" ON "account_transactions"("sequence");

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_payments" ADD CONSTRAINT "customer_payments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_payments" ADD CONSTRAINT "customer_payments_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "pos_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_payment_allocations" ADD CONSTRAINT "customer_payment_allocations_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "customer_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_payment_allocations" ADD CONSTRAINT "customer_payment_allocations_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "account_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_payment_allocations" ADD CONSTRAINT "customer_payment_allocations_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "customer_installments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_installments" ADD CONSTRAINT "customer_installments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_installments" ADD CONSTRAINT "customer_installments_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "account_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_posSaleId_fkey" FOREIGN KEY ("posSaleId") REFERENCES "pos_sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_follow_ups" ADD CONSTRAINT "customer_follow_ups_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_follow_ups" ADD CONSTRAINT "customer_follow_ups_previousId_fkey" FOREIGN KEY ("previousId") REFERENCES "customer_follow_ups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notes" ADD CONSTRAINT "customer_notes_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_documents" ADD CONSTRAINT "customer_documents_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_consents" ADD CONSTRAINT "customer_consents_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_logs" ADD CONSTRAINT "message_logs_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_logs" ADD CONSTRAINT "message_logs_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "message_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One device is with one customer at a time.
CREATE UNIQUE INDEX "customer_devices_serial_active_key"
  ON "customer_devices" ("serialNumber") WHERE "status" <> 'RETURNED';

ALTER TABLE "customer_payments" ADD CONSTRAINT "customer_payments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "customer_payment_allocations" ADD CONSTRAINT "customer_payment_allocations_amount_check" CHECK ("amount" > 0);
ALTER TABLE "customer_installments" ADD CONSTRAINT "customer_installments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "crm_settings" ADD CONSTRAINT "crm_settings_single_check" CHECK ("id" = 1);

-- Customers from before this module are not new ones.
INSERT INTO "customer_profiles" ("customerId", "stage", "updatedAt")
SELECT u."id", 'ACTIVE', CURRENT_TIMESTAMP FROM "users" u
WHERE NOT EXISTS (SELECT 1 FROM "admin_users" a WHERE a."userId" = u."id");

INSERT INTO "crm_settings" ("id") VALUES (1);

INSERT INTO "message_templates" ("id", "name", "commercial", "body", "updatedAt")
SELECT gen_random_uuid(), name, commercial, body, CURRENT_TIMESTAMP FROM (VALUES
  ('Randevu hatırlatma', false, 'Sayın {customerName}, {appointmentDate} tarihli randevunuzu hatırlatırız. {businessName}'),
  ('Cihaz kontrol hatırlatması', false, 'Sayın {customerName}, {deviceModel} cihazınızın kontrol zamanı geldi. Randevu için bizi arayabilirsiniz. {businessName}'),
  ('Garanti süresi bilgilendirmesi', false, 'Sayın {customerName}, {deviceModel} cihazınızın garantisi {warrantyEndDate} tarihinde sona erecektir. {businessName}'),
  ('Ödeme hatırlatması', false, 'Sayın {customerName}, {amount} tutarındaki ödemenizin vadesi {dueDate}. {businessName}'),
  ('Geciken ödeme bildirimi', false, 'Sayın {customerName}, {dueDate} vadeli {amount} tutarındaki ödemeniz gecikmiştir. {businessName}'),
  ('Cihaz bakım hatırlatması', false, 'Sayın {customerName}, {deviceModel} cihazınızın bakım zamanı geldi. {businessName}'),
  ('Müşteri memnuniyet mesajı', true, 'Sayın {customerName}, bizi tercih ettiğiniz için teşekkür ederiz. Görüşlerinizi bizimle paylaşabilirsiniz. {businessName}'),
  ('Genel bilgilendirme', true, 'Sayın {customerName}, {businessName} olarak bilgilendirmek isteriz: ')
) AS t(name, commercial, body);

-- New permissions, so no seed run is needed.
INSERT INTO "admin_permissions" ("id", "code", "description", "updatedAt")
SELECT gen_random_uuid(), code, code, CURRENT_TIMESTAMP
FROM unnest(ARRAY[
  'customer.archive', 'customer.followup', 'customer.device.read',
  'customer.device.write', 'customer.appointment', 'customer.statement',
  'customer.payment', 'customer.credit', 'customer.report', 'message.read',
  'message.send', 'message.template.manage', 'message.settings.manage'
]) AS code
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "admin_roles" ("id", "code", "description", "updatedAt")
VALUES (gen_random_uuid(), 'SALES', 'SALES', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "admin_role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "admin_roles" r
JOIN "admin_permissions" p
  ON (r."code" = 'SUPER_ADMIN' AND (p."code" LIKE 'customer.%' OR p."code" LIKE 'message.%'))
  OR (r."code" = 'ACCOUNTING' AND p."code" IN (
    'customer.statement', 'customer.payment', 'customer.credit', 'customer.report', 'message.read'))
  OR (r."code" = 'CUSTOMER_MANAGER' AND p."code" IN (
    'customer.archive', 'customer.followup', 'customer.device.read',
    'customer.device.write', 'customer.appointment', 'message.read', 'message.send'))
  OR (r."code" = 'SALES' AND p."code" IN (
    'customer.read', 'customer.update', 'customer.followup', 'customer.device.read',
    'customer.device.write', 'customer.appointment', 'customer.statement',
    'customer.payment', 'message.read', 'message.send', 'pos.read', 'pos.sell',
    'pos.discount', 'pos.refund', 'product.read', 'stock.read', 'pricing.read'))
ON CONFLICT DO NOTHING;
