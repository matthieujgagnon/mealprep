-- Sharing with friends: add-only. A friend's recipe arrives as a copy with these marks.
ALTER TABLE "Recipe" ADD COLUMN "sharedAt" TIMESTAMP(3);
ALTER TABLE "Recipe" ADD COLUMN "sharedById" TEXT;
ALTER TABLE "Recipe" ADD COLUMN "sharedByName" TEXT;
ALTER TABLE "Recipe" ADD COLUMN "sharedSourceId" TEXT;
ALTER TABLE "Recipe" ADD COLUMN "sharedSeen" BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX "Recipe_sharedSourceId_idx" ON "Recipe"("sharedSourceId");

CREATE TABLE "Friendship" (
    "id" TEXT NOT NULL,
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Friendship_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Friendship_userAId_userBId_key" ON "Friendship"("userAId", "userBId");
CREATE INDEX "Friendship_userBId_idx" ON "Friendship"("userBId");
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ShareLink" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "recipeId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShareLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ShareLink_token_key" ON "ShareLink"("token");
CREATE INDEX "ShareLink_senderId_idx" ON "ShareLink"("senderId");
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
