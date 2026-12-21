import { describe, expect, it } from "vitest";
import { cleanAboutYou, hasAnswers, shouldAsk } from "./aboutYou.js";

const now = new Date("2026-12-20T12:00:00");

describe("About you", () => {
  it("keeps what it understands and drops the rest, without failing", () => {
    const { profile, problems } = cleanAboutYou(
      { birthMonth: 2, birthDay: 30, birthYear: 1990, city: "  Montréal  ", postalCode: "h2t2s3", adults: 2, kids: 99, eats: "carnivore", cookingLevel: "confident", favouriteStores: ["Maxi", "Nope", "Maxi"], heardFrom: "friend" },
      { now }
    );
    expect(profile).toMatchObject({ birthMonth: 2, birthDay: null, birthYear: 1990, city: "Montréal", postalCode: "H2T 2S3", adults: 2, kids: null, eats: null, cookingLevel: "confident", favouriteStores: ["Maxi"], heardFrom: "friend" });
    expect(problems).toEqual(["birthday"]);
  });

  it("allows Feb 29 when the year is left out", () => {
    expect(cleanAboutYou({ birthMonth: 2, birthDay: 29 }, { now }).profile.birthDay).toBe(29);
  });

  it("points at a postal code it can't read", () => {
    const { profile, problems } = cleanAboutYou({ postalCode: "90210" }, { now });
    expect(profile.postalCode).toBeNull();
    expect(problems).toEqual(["postalCode"]);
  });

  it("keeps allergies only with their own yes (health information)", () => {
    expect(cleanAboutYou({ allergies: ["peanuts"], allergiesOther: "kiwi" }, { now }).profile).toMatchObject({ allergiesOk: false, allergies: [], allergiesOther: null });
    expect(cleanAboutYou({ allergiesOk: true, allergies: ["peanuts", "bacon"], allergiesOther: "kiwi" }, { now }).profile).toMatchObject({ allergiesOk: true, allergies: ["peanuts"], allergiesOther: "kiwi" });
  });

  it("asks once on Home, after a week, until answered or skipped", () => {
    const empty = cleanAboutYou({}, { now }).profile;
    expect(hasAnswers(empty)).toBe(false);
    expect(shouldAsk({ createdAt: "2026-12-10", profile: null }, now)).toBe(true);
    expect(shouldAsk({ createdAt: "2026-12-18", profile: null }, now)).toBe(false);
    expect(shouldAsk({ createdAt: "2026-12-10", profile: null, askedAt: "2026-12-19" }, now)).toBe(false);
    expect(shouldAsk({ createdAt: "2026-12-10", profile: { ...empty, city: "Laval" } }, now)).toBe(false);
  });
});
