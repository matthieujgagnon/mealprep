// Family vote: the rules both the browser and the server use (server/src/routes/family.js imports
// this file). Design: the "Cookbook | Family Meal Voting" canvas, page "Updated design (Dec 20)".
//
// How a week goes:
//  1. Parents pick: a parent puts meals on the ballot (Parents' pick); anyone can add one too.
//  2. Family votes: each person ranks their top `picksEach` (2 to 4). 1st = picksEach points,
//     2nd = one less, ... last = 1 point. A veto (parents) keeps the meal on the ballot, crossed out.
//  3. Set the days: a parent approves a meal for a day; it goes in the Planner as that day's supper,
//     for as many portions as people are home (everyone starts home; a row in "away" is one person
//     out for one supper).
// Diet clashes (who can't eat what) are worked out in lib/familyDiet.js, browser only.

export const ROLES = ["parent", "adult", "kid"];
// Neutral colours on purpose: blue, green, yellow and pink already mean something in the app
// (Inventory, grocery list, deals, hurry).
export const MEMBER_COLOURS = ["orange", "teal", "lilac", "tan", "coral"];
export const DIET_TAGS = ["vegetarian", "noShellfish", "noFish", "noPork", "noNuts", "noSpicy"];
export const PICKS_MIN = 2;
export const PICKS_MAX = 4;
export const NAME_MAX = 30;
export const DAYS = [0, 1, 2, 3, 4, 5, 6];
// Kid mode's "Suggest a meal": each kid's ideas a week. An idea waits for a parent ("suggested")
// until it goes on the ballot or gets "Not this week" ("declined"); either way it counts.
export const KID_IDEAS_PER_WEEK = 2;
export const NOMINATION_STATUSES = ["ballot", "suggested", "declined"];
export const onBallot = (n) => (n?.status ?? "ballot") === "ballot";

// How many ideas a kid has left this week: every meal they added counts, waiting, on the ballot or not.
export function ideasLeft(memberId, nominations) {
  const used = (nominations || []).filter((n) => n.addedById === memberId).length;
  return Math.max(0, KID_IDEAS_PER_WEEK - used);
}

const isDay = (d) => Number.isInteger(d) && d >= 0 && d <= 6;

// What the server keeps for a person's diet: known tags only, once each, with their days.
export function cleanDiets(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const row of value) {
    const tag = row?.tag;
    if (!DIET_TAGS.includes(tag) || seen.has(tag)) continue;
    seen.add(tag);
    const days = [...new Set(Array.isArray(row.days) ? row.days.filter(isDay) : [])].sort();
    out.push({ tag, days: days.length === 7 ? [] : days });
  }
  return out;
}

export function clampPicks(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return 3;
  return Math.min(PICKS_MAX, Math.max(PICKS_MIN, v));
}

// Points for a rank (1 = first choice).
export function points(rank, picksEach) {
  return Math.max(0, picksEach - rank + 1);
}

// The ballot in order: most points first, then the parents' picks, then the oldest.
// Each row: { ...nomination, points, voters: [{ memberId, rank }] }.
export function tally(nominations, votes, picksEach) {
  const rows = (nominations || []).filter(onBallot).map((n) => {
    const mine = (votes || []).filter((v) => v.nominationId === n.id).sort((a, b) => a.rank - b.rank);
    return {
      ...n,
      points: n.vetoed ? 0 : mine.reduce((sum, v) => sum + points(v.rank, picksEach), 0),
      voters: mine.map((v) => ({ memberId: v.memberId, rank: v.rank })),
    };
  });
  const order = new Map((nominations || []).filter(onBallot).map((n, i) => [n.id, i]));
  return rows.sort(
    (a, b) =>
      Number(!!a.vetoed) - Number(!!b.vetoed) ||
      b.points - a.points ||
      Number(!!b.parentsPick) - Number(!!a.parentsPick) ||
      order.get(a.id) - order.get(b.id)
  );
}

// One person's ranking, as nomination ids in rank order.
export function rankingOf(memberId, votes) {
  return (votes || [])
    .filter((v) => v.memberId === memberId)
    .sort((a, b) => a.rank - b.rank)
    .map((v) => v.nominationId);
}

// Tapping a meal in "Your rank": not ranked -> next free rank (if any left); ranked -> off, the
// ones after it move up.
export function toggleRank(ranking, nominationId, picksEach) {
  if (ranking.includes(nominationId)) return ranking.filter((id) => id !== nominationId);
  if (ranking.length >= picksEach) return ranking;
  return [...ranking, nominationId];
}

// Who is home for each day's supper: day -> [memberId].
export function homeByDay(members, away) {
  const out = new Map(DAYS.map((d) => [d, []]));
  const awaySet = new Set((away || []).map((a) => `${a.memberId}:${a.dayOfWeek}`));
  for (const d of DAYS) {
    for (const m of members || []) if (!awaySet.has(`${m.id}:${d}`)) out.get(d).push(m.id);
  }
  return out;
}

// Portions for a supper: the people home, never under 1.
export function portionsFor(members, away, day) {
  return Math.max(1, homeByDay(members, away).get(day)?.length ?? 0);
}

// Who may do what. Step 1 runs on one account: the owner is always a parent and chooses whom
// they are "viewing as"; these say what that person's screen offers.
export const canRunVote = (member) => member?.role === "parent";
// Whose "who's home" row a person may change: parents any row; an adult their own; a kid none.
export function canEditAway(viewer, member) {
  if (!viewer || !member) return false;
  if (viewer.role === "parent") return true;
  return viewer.role === "adult" && viewer.id === member.id;
}
