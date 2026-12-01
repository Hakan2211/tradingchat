-- AlterTable
ALTER TABLE "NewsTicker" ADD COLUMN "marketCap" REAL;

-- AlterTable
ALTER TABLE "SymbolUniverse" ADD COLUMN "capUpdatedAt" DATETIME;
ALTER TABLE "SymbolUniverse" ADD COLUMN "marketCap" REAL;

-- CreateTable
CREATE TABLE "DilutionTrackerCache" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "status" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "NewsTicker_marketCap_idx" ON "NewsTicker"("marketCap");
