-- CreateTable
CREATE TABLE "DealPhoto" (
    "url" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "body" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealPhoto_pkey" PRIMARY KEY ("url")
);
