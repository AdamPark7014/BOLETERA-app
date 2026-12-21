-- Arte de eventos y artistas: juego de imágenes por dispositivo (JSON, aditivo; image y bannerImage siguen igual).
ALTER TABLE "Event" ADD COLUMN "artwork" JSONB;
ALTER TABLE "Artist" ADD COLUMN "artwork" JSONB;
