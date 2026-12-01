// "What goes where" (client components/BinNight.jsx, lib/binRules.js): the account's corrections to
// where a kind of food or packaging goes, for a town whose rules are not the app's table. Saved as
// { "food:meat": "garbage", "pack:tray": "garbage" }: the kind, and one of the three bins.
export const BINS = ["compost", "recycling", "garbage"];
const KEY = /^(food|pack):[A-Za-z]{1,24}$/;
const MAX = 40;

// What the browser gets: the corrections, {} when there are none.
export function binFixesOf(user) {
  const fixes = user.binFixes;
  return fixes && typeof fixes === "object" && !Array.isArray(fixes) ? fixes : {};
}

// The whole set as the browser sent it, cleaned, or null when any of it is not a kind and a bin.
export function cleanBinFixes(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const entries = Object.entries(body);
  if (entries.length > MAX) return null;
  for (const [key, bin] of entries) if (!KEY.test(key) || !BINS.includes(bin)) return null;
  return Object.fromEntries(entries);
}
