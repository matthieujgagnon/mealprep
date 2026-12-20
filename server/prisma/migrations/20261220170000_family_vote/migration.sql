-- Family vote, step 1 (lib/family.js): new tables only, nothing existing changes.
-- CreateTable
CREATE TABLE "FamilyMember" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "isSelf" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'kid',
    "colour" TEXT NOT NULL DEFAULT 'orange',
    "diets" JSONB NOT NULL DEFAULT '[]',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyWeek" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "picksEach" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyWeek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyNomination" (
    "id" TEXT NOT NULL,
    "weekId" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "parentsPick" BOOLEAN NOT NULL DEFAULT false,
    "addedById" TEXT,
    "vetoed" BOOLEAN NOT NULL DEFAULT false,
    "approvedDay" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyNomination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyVote" (
    "id" TEXT NOT NULL,
    "weekId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "nominationId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,

    CONSTRAINT "FamilyVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyAway" (
    "id" TEXT NOT NULL,
    "weekId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,

    CONSTRAINT "FamilyAway_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FamilyMember_ownerId_idx" ON "FamilyMember"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyWeek_ownerId_weekStart_key" ON "FamilyWeek"("ownerId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyNomination_weekId_recipeId_key" ON "FamilyNomination"("weekId", "recipeId");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyVote_weekId_memberId_rank_key" ON "FamilyVote"("weekId", "memberId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyVote_memberId_nominationId_key" ON "FamilyVote"("memberId", "nominationId");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyAway_weekId_memberId_dayOfWeek_key" ON "FamilyAway"("weekId", "memberId", "dayOfWeek");

-- AddForeignKey
ALTER TABLE "FamilyMember" ADD CONSTRAINT "FamilyMember_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyWeek" ADD CONSTRAINT "FamilyWeek_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyNomination" ADD CONSTRAINT "FamilyNomination_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "FamilyWeek"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyNomination" ADD CONSTRAINT "FamilyNomination_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyVote" ADD CONSTRAINT "FamilyVote_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "FamilyWeek"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyVote" ADD CONSTRAINT "FamilyVote_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyVote" ADD CONSTRAINT "FamilyVote_nominationId_fkey" FOREIGN KEY ("nominationId") REFERENCES "FamilyNomination"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyAway" ADD CONSTRAINT "FamilyAway_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "FamilyWeek"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyAway" ADD CONSTRAINT "FamilyAway_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "FamilyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
