CREATE TYPE "BotType" AS ENUM ('TELEGRAM', 'WHATSAPP');
CREATE TABLE "User" (
  "id" TEXT NOT NULL, "username" TEXT NOT NULL, "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Bot" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "name" TEXT NOT NULL, "type" "BotType" NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Disconnected', "enabled" BOOLEAN NOT NULL DEFAULT true,
  "messageCount" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Bot_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TelegramSession" (
  "id" TEXT NOT NULL, "botId" TEXT NOT NULL, "encryptedToken" TEXT NOT NULL,
  "webhookUrl" TEXT, "webhookSecret" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "TelegramSession_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "WhatsAppSession" (
  "id" TEXT NOT NULL, "botId" TEXT NOT NULL, "phoneNumber" TEXT,
  "authStateLocation" TEXT NOT NULL, "connectionStatus" TEXT NOT NULL DEFAULT 'Initializing',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppSession_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "BotCommand" (
  "id" TEXT NOT NULL, "botId" TEXT NOT NULL, "command" TEXT NOT NULL, "response" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "BotCommand_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "BotSettings" (
  "id" TEXT NOT NULL, "botId" TEXT NOT NULL, "autoReply" BOOLEAN NOT NULL DEFAULT true,
  "welcomeMessage" TEXT NOT NULL DEFAULT 'Halo! Ada yang bisa saya bantu?',
  "fallbackMessage" TEXT NOT NULL DEFAULT 'Maaf, saya belum memahami pesan itu.',
  CONSTRAINT "BotSettings_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ActivityLog" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "botId" TEXT, "action" TEXT NOT NULL,
  "details" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "Bot_userId_type_idx" ON "Bot"("userId", "type");
CREATE UNIQUE INDEX "TelegramSession_botId_key" ON "TelegramSession"("botId");
CREATE UNIQUE INDEX "WhatsAppSession_botId_key" ON "WhatsAppSession"("botId");
CREATE UNIQUE INDEX "BotCommand_botId_command_key" ON "BotCommand"("botId", "command");
CREATE UNIQUE INDEX "BotSettings_botId_key" ON "BotSettings"("botId");
CREATE INDEX "ActivityLog_userId_createdAt_idx" ON "ActivityLog"("userId", "createdAt");
ALTER TABLE "Bot" ADD CONSTRAINT "Bot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramSession" ADD CONSTRAINT "TelegramSession_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppSession" ADD CONSTRAINT "WhatsAppSession_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BotCommand" ADD CONSTRAINT "BotCommand_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BotSettings" ADD CONSTRAINT "BotSettings_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
