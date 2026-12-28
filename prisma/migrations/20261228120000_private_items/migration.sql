-- AlterTable
ALTER TABLE "Favorite" ADD COLUMN     "privateData" TEXT;

-- AlterTable
ALTER TABLE "StickyNote" ADD COLUMN     "privateData" TEXT;

-- AlterTable
ALTER TABLE "Todo" ADD COLUMN     "privateData" TEXT;

-- CreateTable
CREATE TABLE "Vault" (
    "userId" TEXT NOT NULL,
    "salt" TEXT NOT NULL,
    "iterations" INTEGER NOT NULL,
    "passphraseWrapped" TEXT NOT NULL,
    "recoveryWrapped" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Vault_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "Vault" ADD CONSTRAINT "Vault_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 예전 감사 로그에는 메모 내용 일부와 즐겨찾기 제목이 평문으로 남아 있다. 이제 ID만 기록하므로 지운다.
UPDATE "AuditLog" SET "target" = '(내용 삭제됨)', "meta" = NULL WHERE "action" LIKE 'note.%' OR "action" LIKE 'favorite.%';
