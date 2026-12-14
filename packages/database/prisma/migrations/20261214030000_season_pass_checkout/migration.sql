-- Compra de abono en línea con cobro (antes solo había venta en mostrador).
CREATE TABLE "SeasonPassCheckout" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "seasonPassId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'MXN',
    "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CARD',
    "buyerEmail" VARCHAR(255) NOT NULL,
    "buyerName" TEXT NOT NULL,
    "paymentId" TEXT,
    "purchaseId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonPassCheckout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SeasonPassCheckout_publicId_key" ON "SeasonPassCheckout"("publicId");
CREATE UNIQUE INDEX "SeasonPassCheckout_purchaseId_key" ON "SeasonPassCheckout"("purchaseId");
CREATE INDEX "SeasonPassCheckout_organizationId_status_createdAt_idx" ON "SeasonPassCheckout"("organizationId", "status", "createdAt");
CREATE INDEX "SeasonPassCheckout_userId_status_idx" ON "SeasonPassCheckout"("userId", "status");
CREATE INDEX "SeasonPassCheckout_seasonPassId_status_idx" ON "SeasonPassCheckout"("seasonPassId", "status");

ALTER TABLE "SeasonPassCheckout" ADD CONSTRAINT "SeasonPassCheckout_seasonPassId_fkey" FOREIGN KEY ("seasonPassId") REFERENCES "SeasonPass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
