-- CreateTable
CREATE TABLE "DriveAccount" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "googleSub" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "needsReconnect" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriveAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriveRoot" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "driveId" TEXT,
    "name" TEXT NOT NULL,
    "order" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "DriveRoot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriveAccount_ownerId_googleSub_key" ON "DriveAccount"("ownerId", "googleSub");

-- CreateIndex
CREATE INDEX "DriveRoot_ownerId_idx" ON "DriveRoot"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "DriveRoot_accountId_folderId_key" ON "DriveRoot"("accountId", "folderId");

-- AddForeignKey
ALTER TABLE "DriveAccount" ADD CONSTRAINT "DriveAccount_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriveRoot" ADD CONSTRAINT "DriveRoot_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "DriveAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

