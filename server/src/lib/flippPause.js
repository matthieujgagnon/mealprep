// When Flipp refuses the import (it answers 401, 403 or 429), the app stops
// asking it anything - imports, the store picker, "Get this week's flyers
// now" - until the next week's flyers (Thursday 8 am in Montreal). One
// pause for the whole app, kept on AppSettings so a restart doesn't lift it.
import { prisma } from "./prisma.js";
import { DEFAULT_AI_DAILY_LIMIT } from "./aiLimit.js";
import { flippError, nextFlyerStart } from "./flipp.js";

// { until, status } while paused, else null.
export async function flippPause(now = new Date(), db = prisma) {
  const settings = await db.appSettings.findUnique({ where: { id: "app" } });
  const until = settings?.flippPausedUntil;
  return until && new Date(until) > now ? { until: new Date(until), status: settings.flippPauseStatus ?? null } : null;
}

export async function pauseFlipp(status, now = new Date(), db = prisma) {
  const until = nextFlyerStart(now);
  await db.appSettings.upsert({
    where: { id: "app" },
    update: { flippPausedUntil: until, flippPauseStatus: status ?? null },
    create: { id: "app", aiDailyLimit: DEFAULT_AI_DAILY_LIMIT, flippPausedUntil: until, flippPauseStatus: status ?? null },
  });
  console.error(`Flipp refused the import (${status ?? "?"}); no requests to Flipp until ${until.toISOString()}.`);
  return { until, status: status ?? null };
}

// Throws the "paused" error the screens word in their language when Flipp
// is paused; does nothing otherwise.
export async function assertFlippNotPaused(now = new Date(), db = prisma) {
  const pause = await flippPause(now, db);
  if (!pause) return;
  throw flippError("paused", { until: pause.until.toISOString().slice(0, 10) }, `Flipp is paused until ${pause.until.toISOString()}`);
}

// Lifts the pause (Admin's "Resume now").
export async function resumeFlipp(db = prisma) {
  await db.appSettings.updateMany({ where: { id: "app" }, data: { flippPausedUntil: null, flippPauseStatus: null } });
}
