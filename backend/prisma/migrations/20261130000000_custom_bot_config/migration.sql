ALTER TABLE "BotCommand" ADD COLUMN "prefix" TEXT NOT NULL DEFAULT '.', ADD COLUMN "description" TEXT NOT NULL DEFAULT '', ADD COLUMN "commandType" TEXT NOT NULL DEFAULT 'TEXT', ADD COLUMN "permission" TEXT NOT NULL DEFAULT 'PUBLIC', ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "platform" "BotType" NOT NULL DEFAULT 'WHATSAPP', ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "BotSettings" ADD COLUMN "commandPrefix" TEXT NOT NULL DEFAULT '.';
CREATE TABLE "BotMenu" (
  "id" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "platform" "BotType" NOT NULL,
  "draft" JSONB NOT NULL,
  "publishedConfig" JSONB NOT NULL,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BotMenu_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BotMenu_botId_key" ON "BotMenu"("botId");
ALTER TABLE "BotMenu" ADD CONSTRAINT "BotMenu_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "CommandTemplate" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "platform" "BotType",
  "command" TEXT NOT NULL,
  "response" TEXT NOT NULL,
  "permission" TEXT NOT NULL DEFAULT 'PUBLIC',
  "commandType" TEXT NOT NULL DEFAULT 'TEXT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CommandTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CommandTemplate_userId_platform_idx" ON "CommandTemplate"("userId", "platform");
ALTER TABLE "CommandTemplate" ADD CONSTRAINT "CommandTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "MessageTemplate" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "platform" "BotType",
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MessageTemplate_userId_platform_idx" ON "MessageTemplate"("userId", "platform");
ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

UPDATE "BotCommand" AS c SET "platform"=b."type", "prefix"=CASE WHEN b."type"='TELEGRAM' THEN '/' ELSE '.' END FROM "Bot" AS b WHERE c."botId"=b."id";

CREATE TABLE "PublishedConfiguration" (
  "id" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "platform" "BotType" NOT NULL,
  "kind" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "config" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PublishedConfiguration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PublishedConfiguration_botId_kind_version_key" ON "PublishedConfiguration"("botId", "kind", "version");
CREATE INDEX "PublishedConfiguration_botId_createdAt_idx" ON "PublishedConfiguration"("botId", "createdAt");
ALTER TABLE "PublishedConfiguration" ADD CONSTRAINT "PublishedConfiguration_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
