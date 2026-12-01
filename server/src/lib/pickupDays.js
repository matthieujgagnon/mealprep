// Pickup days: the day of the week each bin goes out, set by the person in the account menu
// (client components/PickupDays.jsx). 0 = Monday ... 6 = Sunday, like the Planner's days; null = not
// set (many towns have no compost pickup). `remind`: show what to put out the evening before.
export const PICKUP_BINS = ["compost", "recycling", "garbage"];
const COLUMN = { compost: "pickupCompost", recycling: "pickupRecycling", garbage: "pickupGarbage" };

// What the browser gets: { compost, recycling, garbage, remind }.
export function pickupOf(user) {
  return {
    compost: user.pickupCompost ?? null,
    recycling: user.pickupRecycling ?? null,
    garbage: user.pickupGarbage ?? null,
    remind: user.pickupRemind ?? true,
  };
}

// The columns to save for what the browser sent ({ compost?, recycling?, garbage?, remind? }: a day
// 0 to 6 or null for each bin given, true or false for remind), or null when any of it is not that.
export function cleanPickup(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const data = {};
  for (const bin of PICKUP_BINS) {
    if (body[bin] === undefined) continue;
    const day = body[bin];
    if (day !== null && !(Number.isInteger(day) && day >= 0 && day <= 6)) return null;
    data[COLUMN[bin]] = day;
  }
  if (body.remind !== undefined) {
    if (typeof body.remind !== "boolean") return null;
    data.pickupRemind = body.remind;
  }
  return Object.keys(data).length > 0 ? data : null;
}
