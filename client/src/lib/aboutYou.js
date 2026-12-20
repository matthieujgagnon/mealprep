// "About you" (account menu › About you; design: the "Cookbook | Profile Pictures" canvas, step 2):
// a few things the app gathers about the person and shows to nobody else (not friends, not groups;
// only them and the admin's Law 25 report). Every answer is optional and the page says why each is
// asked. Shared by the page (components/AboutYou.jsx) and the server (routes/aboutYou.js), so the
// choices and the checks are one list.
//
// Allergies are health information, so they are kept only while `allergiesOk` is on (their own tick
// box); turning it off clears them.

export const EATS = ["everything", "vegetarian", "vegan", "pescatarian", "halal", "kosher"];
export const ALLERGIES = ["peanuts", "treeNuts", "shellfish", "fish", "eggs", "milk", "gluten", "soy", "sesame"];
export const COOKING = ["beginner", "comfortable", "confident"];
export const STORES = ["Maxi", "Super C", "IGA", "Metro", "Provigo", "Costco", "Walmart", "Adonis"];
export const HEARD = ["friend", "social", "search", "other"];

export const CITY_MAX = 60;
export const OTHER_MAX = 80;
export const PEOPLE_MAX = 12;

// The Home card asks once, after the account is this many days old.
export const ASK_AFTER_DAYS = 7;

const POSTAL = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d$/i;

const clean = (v, max) => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
};
const oneOf = (v, list) => (list.includes(v) ? v : null);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const daysIn = (month, year) => new Date(year ?? 2024, month, 0).getDate(); // 2024: Feb 29 is fine without a year

// The answers as they are kept: anything not understood becomes empty, never an error, so a half-filled
// page always saves. Returns { profile, problems } where problems names fields typed but not
// understood (postalCode, birthday), for the page to point at.
export function cleanAboutYou(input = {}, { now = new Date() } = {}) {
  const problems = [];
  const year = int(input.birthYear, 1900, now.getFullYear());
  const month = int(input.birthMonth, 1, 12);
  let day = int(input.birthDay, 1, 31);
  if (day && month && day > daysIn(month, year)) day = null;
  if ((input.birthDay != null && !day) || (input.birthYear != null && !year)) problems.push("birthday");

  let postalCode = clean(input.postalCode, 7);
  if (postalCode) {
    if (POSTAL.test(postalCode)) postalCode = postalCode.replace(/\s/g, "").toUpperCase().replace(/^(.{3})/, "$1 ");
    else {
      problems.push("postalCode");
      postalCode = null;
    }
  }
  const allergiesOk = input.allergiesOk === true;
  const allergies = allergiesOk && Array.isArray(input.allergies) ? [...new Set(input.allergies.filter((a) => ALLERGIES.includes(a)))] : [];
  const stores = Array.isArray(input.favouriteStores) ? [...new Set(input.favouriteStores.filter((s) => STORES.includes(s)))] : [];

  const profile = {
    birthMonth: month,
    birthDay: month ? day : null,
    birthYear: year,
    city: clean(input.city, CITY_MAX),
    postalCode,
    adults: int(input.adults, 0, PEOPLE_MAX),
    kids: int(input.kids, 0, PEOPLE_MAX),
    eats: oneOf(input.eats, EATS),
    allergiesOk,
    allergies,
    allergiesOther: allergiesOk ? clean(input.allergiesOther, OTHER_MAX) : null,
    cookingLevel: oneOf(input.cookingLevel, COOKING),
    favouriteStores: stores,
    heardFrom: oneOf(input.heardFrom, HEARD),
  };
  return { profile, problems };
}

// Whether anything is filled in (the Home card stops asking once something is).
export function hasAnswers(profile) {
  if (!profile) return false;
  return Object.entries(profile).some(([k, v]) => k !== "allergiesOk" && (Array.isArray(v) ? v.length > 0 : v != null && v !== false));
}

// Home's one-time card: an account at least ASK_AFTER_DAYS old, never answered, never skipped.
export function shouldAsk({ createdAt, profile, askedAt }, now = new Date()) {
  if (askedAt || hasAnswers(profile) || !createdAt) return false;
  return now - new Date(createdAt) >= ASK_AFTER_DAYS * 24 * 60 * 60 * 1000;
}
