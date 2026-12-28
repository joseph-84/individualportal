-- AlterTable
ALTER TABLE "User" ADD COLUMN     "googleSub" TEXT,
ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'member',
ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PagePermission" (
    "userId" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "PagePermission_pkey" PRIMARY KEY ("userId","page")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");

-- AddForeignKey
ALTER TABLE "PagePermission" ADD CONSTRAINT "PagePermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 이 마이그레이션 이전의 계정은 모두 비밀번호로 로그인하던 전체 권한 계정이다.
UPDATE "User" SET "role" = 'admin';
