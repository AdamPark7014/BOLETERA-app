-- Conceptos de cobro parametrizables (16-12-2026). Solo agrega: tipos, columnas y tablas nuevas.
CREATE TYPE "ChargeConcept" AS ENUM ('SERVICE_FEE', 'ORDER_FEE', 'PAYMENT_METHOD_FEE', 'FACILITY_FEE', 'DELIVERY_FEE', 'ADDON_FEE', 'RESALE_SELLER_FEE', 'RESALE_BUYER_FEE', 'PROMOTER_COMMISSION', 'COURTESY_FEE', 'CHARGEBACK_FEE', 'MUNICIPAL_TAX_INFO');
CREATE TYPE "ChargeScope" AS ENUM ('PLATFORM', 'ORGANIZATION', 'EVENT', 'OFFER');
CREATE TYPE "ChargeUnit" AS ENUM ('TICKET', 'ORDER');
CREATE TYPE "ChargePayer" AS ENUM ('BUYER', 'PROMOTER', 'VENUE');
CREATE TYPE "ChargeBeneficiary" AS ENUM ('PLATFORM', 'VENUE', 'PROMOTER');
CREATE TYPE "TicketVatTreatment" AS ENUM ('EXEMPT', 'TAXED');

ALTER TABLE "Event" ADD COLUMN "ticketVatTreatment" "TicketVatTreatment" NOT NULL DEFAULT 'EXEMPT';
ALTER TABLE "Event" ADD COLUMN "municipalTaxRate" DECIMAL(5,4);
ALTER TABLE "Order" ADD COLUMN "chargeLines" JSONB;
ALTER TABLE "PromoterPayout" ADD COLUMN "reserveAmount" DECIMAL(12,2);
ALTER TABLE "PromoterPayout" ADD COLUMN "reserveReleaseAt" TIMESTAMP(3);

CREATE TABLE "ChargeRule" (
    "id" TEXT NOT NULL,
    "concept" "ChargeConcept" NOT NULL,
    "scope" "ChargeScope" NOT NULL,
    "organizationId" TEXT,
    "eventId" TEXT,
    "offerId" TEXT,
    "channel" "SalesChannel",
    "paymentMethod" "PaymentMethod",
    "minInstallments" INTEGER,
    "label" TEXT,
    "percent" DECIMAL(7,6) NOT NULL DEFAULT 0,
    "fixedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "minAmount" DECIMAL(12,2),
    "maxAmount" DECIMAL(12,2),
    "tiers" JSONB,
    "perUnit" "ChargeUnit" NOT NULL DEFAULT 'TICKET',
    "payer" "ChargePayer" NOT NULL DEFAULT 'BUYER',
    "absorbedByPromoter" BOOLEAN NOT NULL DEFAULT false,
    "beneficiary" "ChargeBeneficiary" NOT NULL DEFAULT 'PLATFORM',
    "rebatePercent" DECIMAL(5,4),
    "vatRate" DECIMAL(5,4) NOT NULL DEFAULT 0.16,
    "refundable" BOOLEAN NOT NULL DEFAULT true,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "activeFrom" TIMESTAMP(3),
    "activeTo" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChargeRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ChargeRule_scope_concept_idx" ON "ChargeRule"("scope", "concept");
CREATE INDEX "ChargeRule_organizationId_idx" ON "ChargeRule"("organizationId");
CREATE INDEX "ChargeRule_eventId_idx" ON "ChargeRule"("eventId");
CREATE INDEX "ChargeRule_offerId_idx" ON "ChargeRule"("offerId");

CREATE TABLE "PromoterPayoutLine" (
    "id" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,
    "concept" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "vat" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromoterPayoutLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PromoterPayoutLine_payoutId_idx" ON "PromoterPayoutLine"("payoutId");
CREATE INDEX "PromoterPayoutLine_orderId_idx" ON "PromoterPayoutLine"("orderId");
ALTER TABLE "PromoterPayoutLine" ADD CONSTRAINT "PromoterPayoutLine_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "PromoterPayout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
