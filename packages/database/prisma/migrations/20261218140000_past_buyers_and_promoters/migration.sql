-- CreateTable
CREATE TABLE "PastBuyer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "email" TEXT,
    "firstName" TEXT,
    "lastName" TEXT,
    "phone" TEXT,
    "postalCode" TEXT,
    "registeredAt" TIMESTAMP(3),
    "lastAccessAt" TIMESTAMP(3),
    "acceptsOffers" BOOLEAN,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PastBuyer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailingContact" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailingContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PastPromoter" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PastPromoter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_EventToPastPromoter" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_EventToPastPromoter_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_PastPromoterToVenue" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_PastPromoterToVenue_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "PastBuyer_organizationId_email_idx" ON "PastBuyer"("organizationId", "email");

-- CreateIndex
CREATE INDEX "PastBuyer_organizationId_registeredAt_idx" ON "PastBuyer"("organizationId", "registeredAt");

-- CreateIndex
CREATE UNIQUE INDEX "PastBuyer_organizationId_source_externalId_key" ON "PastBuyer"("organizationId", "source", "externalId");

-- CreateIndex
CREATE INDEX "MailingContact_organizationId_optedOut_idx" ON "MailingContact"("organizationId", "optedOut");

-- CreateIndex
CREATE UNIQUE INDEX "MailingContact_organizationId_email_key" ON "MailingContact"("organizationId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "PastPromoter_organizationId_source_externalId_key" ON "PastPromoter"("organizationId", "source", "externalId");

-- CreateIndex
CREATE INDEX "_EventToPastPromoter_B_index" ON "_EventToPastPromoter"("B");

-- CreateIndex
CREATE INDEX "_PastPromoterToVenue_B_index" ON "_PastPromoterToVenue"("B");

-- AddForeignKey
ALTER TABLE "PastBuyer" ADD CONSTRAINT "PastBuyer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingContact" ADD CONSTRAINT "MailingContact_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PastPromoter" ADD CONSTRAINT "PastPromoter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_EventToPastPromoter" ADD CONSTRAINT "_EventToPastPromoter_A_fkey" FOREIGN KEY ("A") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_EventToPastPromoter" ADD CONSTRAINT "_EventToPastPromoter_B_fkey" FOREIGN KEY ("B") REFERENCES "PastPromoter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_PastPromoterToVenue" ADD CONSTRAINT "_PastPromoterToVenue_A_fkey" FOREIGN KEY ("A") REFERENCES "PastPromoter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_PastPromoterToVenue" ADD CONSTRAINT "_PastPromoterToVenue_B_fkey" FOREIGN KEY ("B") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

