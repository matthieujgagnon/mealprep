-- "About you": what the person tells the app about themselves, private, all optional.
CREATE TABLE "AboutYou" (
    "userId" TEXT NOT NULL,
    "birthMonth" INTEGER,
    "birthDay" INTEGER,
    "birthYear" INTEGER,
    "city" TEXT,
    "postalCode" TEXT,
    "adults" INTEGER,
    "kids" INTEGER,
    "eats" TEXT,
    "allergiesOk" BOOLEAN NOT NULL DEFAULT false,
    "allergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allergiesOther" TEXT,
    "cookingLevel" TEXT,
    "favouriteStores" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "heardFrom" TEXT,
    "askedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AboutYou_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "AboutYou" ADD CONSTRAINT "AboutYou_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
