-- CreateTable
CREATE TABLE "DealsCache" (
    "userId" TEXT NOT NULL,
    "sig" TEXT NOT NULL,
    "full" TEXT NOT NULL,
    "lite" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealsCache_pkey" PRIMARY KEY ("userId")
);
