-- Promotor por evento: el admin le crea usuario desde el evento y el promotor solo ve ese evento. Solo agrega.
-- CreateTable
CREATE TABLE "EventPromoterAccess" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "EventPromoterAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventPromoterAccess_eventId_userId_key" ON "EventPromoterAccess"("eventId", "userId");

-- CreateIndex
CREATE INDEX "EventPromoterAccess_userId_idx" ON "EventPromoterAccess"("userId");

-- AddForeignKey
ALTER TABLE "EventPromoterAccess" ADD CONSTRAINT "EventPromoterAccess_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventPromoterAccess" ADD CONSTRAINT "EventPromoterAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
