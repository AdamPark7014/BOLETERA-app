-- Tipos de comprador por evento (descuento por zona), su copia en cada partida, y artistas con su relación a eventos.
-- CreateEnum
CREATE TYPE "EventArtistRole" AS ENUM ('HEADLINER', 'SUPPORT');

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "buyerTypeDoorNote" TEXT,
ADD COLUMN     "buyerTypeId" TEXT,
ADD COLUMN     "buyerTypeName" TEXT;

-- CreateTable
CREATE TABLE "EventBuyerType" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "discountPercent" INTEGER NOT NULL,
    "offerIds" TEXT[],
    "maxPerOrder" INTEGER,
    "requiresGeneral" BOOLEAN NOT NULL DEFAULT false,
    "doorNote" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventBuyerType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Artist" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "bio" TEXT,
    "image" TEXT,
    "genre" TEXT,
    "website" TEXT,
    "instagram" TEXT,
    "spotify" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Artist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventArtist" (
    "eventId" TEXT NOT NULL,
    "artistId" TEXT NOT NULL,
    "role" "EventArtistRole" NOT NULL DEFAULT 'HEADLINER',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EventArtist_pkey" PRIMARY KEY ("eventId","artistId")
);

-- CreateIndex
CREATE INDEX "EventBuyerType_eventId_idx" ON "EventBuyerType"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "EventBuyerType_eventId_name_key" ON "EventBuyerType"("eventId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Artist_slug_key" ON "Artist"("slug");

-- CreateIndex
CREATE INDEX "Artist_organizationId_idx" ON "Artist"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Artist_organizationId_name_key" ON "Artist"("organizationId", "name");

-- CreateIndex
CREATE INDEX "EventArtist_artistId_idx" ON "EventArtist"("artistId");

-- CreateIndex
CREATE INDEX "OrderItem_buyerTypeId_idx" ON "OrderItem"("buyerTypeId");

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_buyerTypeId_fkey" FOREIGN KEY ("buyerTypeId") REFERENCES "EventBuyerType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventBuyerType" ADD CONSTRAINT "EventBuyerType_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artist" ADD CONSTRAINT "Artist_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventArtist" ADD CONSTRAINT "EventArtist_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventArtist" ADD CONSTRAINT "EventArtist_artistId_fkey" FOREIGN KEY ("artistId") REFERENCES "Artist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
