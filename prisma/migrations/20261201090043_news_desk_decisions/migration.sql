-- CreateTable
CREATE TABLE "NewsDeskDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "newsItemId" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "tier" TEXT,
    "outcome" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "movePct" REAL,
    "dayPct" REAL,
    "messageId" TEXT,
    "decidedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsDeskDecision_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "NewsDeskDecision_newsItemId_key" ON "NewsDeskDecision"("newsItemId");

-- CreateIndex
CREATE INDEX "NewsDeskDecision_decidedAt_idx" ON "NewsDeskDecision"("decidedAt");

-- CreateIndex
CREATE INDEX "NewsDeskDecision_ticker_decidedAt_idx" ON "NewsDeskDecision"("ticker", "decidedAt");
