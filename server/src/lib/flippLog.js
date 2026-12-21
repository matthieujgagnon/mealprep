// The Admin page's Flipp tracker: how many requests the app sends Flipp,
// week by week, the latest ones, and whether Flipp is paused
// (lib/flippPause.js). Each import and each store-picker list that reached
// Flipp is one FlippRequest row; nothing about the account is kept.
import { prisma } from "./prisma.js";
import { latestFlyerStart } from "./flipp.js";
import { flippPause } from "./flippPause.js";

const KEEP_MS = 26 * 7 * 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const TRACKER_WEEKS = 8;
const RECENT = 10;

// A fetch that counts what goes through it: { fetchImpl, count() }.
export function countingFetch(fetchImpl = fetch) {
  let n = 0;
  return {
    fetchImpl: (...args) => {
      n++;
      return fetchImpl(...args);
    },
    count: () => n,
  };
}

// Saves one row; never lets a logging problem break an import.
export async function recordFlippRequests({ kind, postalCode, calls, details = {}, ok, status = null }, db = prisma) {
  if (!calls) return;
  try {
    await db.flippRequest.create({
      data: {
        kind,
        // Only the area (H2T), never the full postal code.
        postalCode: String(postalCode || "").replace(/\s+/g, "").toUpperCase().slice(0, 3),
        calls,
        itemPages: details.looked || 0,
        reused: details.reused || 0,
        skipped: details.skipped || 0,
        ok: Boolean(ok),
        status: status ?? null,
      },
    });
    await db.flippRequest.deleteMany({ where: { at: { lt: new Date(Date.now() - KEEP_MS) } } });
  } catch (err) {
    console.error("Couldn't log the Flipp requests:", err);
  }
}

// Rows -> the last TRACKER_WEEKS flyer weeks (Thursday to Thursday), oldest
// first: { start, calls, itemPages, imports, refused }.
export function weekTotals(rows, now = new Date()) {
  const current = latestFlyerStart(now).getTime();
  const weeks = Array.from({ length: TRACKER_WEEKS }, (_, i) => ({
    start: new Date(current - (TRACKER_WEEKS - 1 - i) * WEEK_MS).toISOString(),
    calls: 0,
    itemPages: 0,
    imports: 0,
    refused: 0,
  }));
  const first = current - (TRACKER_WEEKS - 1) * WEEK_MS;
  for (const r of rows) {
    const at = new Date(r.at).getTime();
    if (at < first) continue;
    const week = weeks[Math.min(TRACKER_WEEKS - 1, Math.floor((at - first) / WEEK_MS))];
    week.calls += r.calls;
    week.itemPages += r.itemPages || 0;
    if (r.kind === "import") week.imports++;
    if (r.status) week.refused++;
  }
  return weeks;
}

export async function flippTracker(now = new Date(), db = prisma) {
  const since = new Date(latestFlyerStart(now).getTime() - (TRACKER_WEEKS - 1) * WEEK_MS);
  const [rows, recent, pause] = await Promise.all([
    db.flippRequest.findMany({ where: { at: { gte: since } }, select: { at: true, kind: true, calls: true, itemPages: true, status: true } }),
    db.flippRequest.findMany({ orderBy: { at: "desc" }, take: RECENT }),
    flippPause(now, db),
  ]);
  return {
    pause: pause && { until: pause.until.toISOString(), status: pause.status },
    weeks: weekTotals(rows, now),
    recent: recent.map((r) => ({
      at: r.at.toISOString(),
      kind: r.kind,
      postalCode: r.postalCode,
      calls: r.calls,
      itemPages: r.itemPages,
      reused: r.reused,
      skipped: r.skipped,
      ok: r.ok,
      status: r.status,
    })),
  };
}
