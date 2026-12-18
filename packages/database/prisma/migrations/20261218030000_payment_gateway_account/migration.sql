-- Pasarela de pagos por organización (CentumPay): llaves cifradas desde el panel.
ALTER TYPE "PaymentGateway" ADD VALUE IF NOT EXISTS 'CENTUMPAY';

CREATE TABLE "PaymentGatewayAccount" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "credentialsEnc" TEXT,
    "credentialHints" JSONB,
    "testMode" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastVerifiedAt" TIMESTAMP(3),
    "lastVerifyError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "PaymentGatewayAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentGatewayAccount_organizationId_key" ON "PaymentGatewayAccount"("organizationId");

ALTER TABLE "PaymentGatewayAccount" ADD CONSTRAINT "PaymentGatewayAccount_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
