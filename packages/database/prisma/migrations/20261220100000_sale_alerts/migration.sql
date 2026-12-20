-- «Avísame cuando abra la venta».
-- CreateTable
CREATE TABLE "SaleAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "SaleAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SaleAlert_eventId_notifiedAt_idx" ON "SaleAlert"("eventId", "notifiedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SaleAlert_userId_eventId_key" ON "SaleAlert"("userId", "eventId");

-- AddForeignKey
ALTER TABLE "SaleAlert" ADD CONSTRAINT "SaleAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleAlert" ADD CONSTRAINT "SaleAlert_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

