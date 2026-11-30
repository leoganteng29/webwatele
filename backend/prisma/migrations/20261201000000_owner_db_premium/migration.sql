-- Owner Telegram ID per bot (diisi dari web saat koneksi).
ALTER TABLE "TelegramSession" ADD COLUMN "ownerId" TEXT;

-- Premium per user per bot (/addprem, /delprem, /listprem).
CREATE TABLE "BotPremium" (
  "id" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BotPremium_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BotPremium_botId_userId_key" ON "BotPremium"("botId", "userId");
ALTER TABLE "BotPremium" ADD CONSTRAINT "BotPremium_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
