-- Family vote kid mode: a kid's meal idea waits for a parent ("suggested") before it is on the ballot.
ALTER TABLE "FamilyNomination" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ballot';
