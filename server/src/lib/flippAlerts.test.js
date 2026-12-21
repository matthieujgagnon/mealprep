import { describe, expect, it } from "vitest";
import { alertAddress, alertEmail, flippWarnings } from "./flippAlerts.js";

const weeks = (list) => list.map((calls) => ({ calls }));
const now = new Date("2026-12-19T15:00:00Z"); // two days into the week that began Thu Dec 17
const early = new Date("2026-12-17T20:00:00Z"); // eight hours in

describe("Flipp warning signs", () => {
  const usual = weeks([2600, 2700, 2650, 2800, 2750, 2700, 2720, 2500]);
  const ok = [{ ok: true, status: null }];

  it("says nothing in a normal week", () => {
    expect(flippWarnings({ pause: null, weeks: usual, thisWeekImports: ok }, now)).toEqual([]);
  });

  it("warns first when Flipp refused us", () => {
    const pause = { until: "2026-12-24T12:00:00.000Z", status: 403 };
    const out = flippWarnings({ pause, weeks: usual, thisWeekImports: [{ ok: false, status: 403 }] }, now);
    expect(out[0]).toMatchObject({ code: "refused", level: "alert", vars: { status: 403 } });
    expect(out.map((w) => w.code)).not.toContain("failing");
  });

  it("warns a day in when no import worked, or none ran", () => {
    expect(flippWarnings({ pause: null, weeks: usual, thisWeekImports: [{ ok: false }, { ok: false }] }, now).map((w) => w.code)).toEqual(["failing"]);
    expect(flippWarnings({ pause: null, weeks: usual, thisWeekImports: [] }, now).map((w) => w.code)).toEqual(["silent"]);
    // Not in the first hours of the week: the import may simply not have run yet.
    expect(flippWarnings({ pause: null, weeks: usual, thisWeekImports: [] }, early)).toEqual([]);
  });

  it("warns when this week's requests are over twice the usual", () => {
    const out = flippWarnings({ pause: null, weeks: weeks([2600, 2700, 2650, 2800, 2750, 2700, 2720, 6000]), thisWeekImports: ok }, now);
    expect(out).toEqual([{ code: "spike", level: "watch", vars: { calls: 6000, usual: 2700 } }]);
    // A small week doubling isn't a spike.
    expect(flippWarnings({ pause: null, weeks: weeks([100, 120, 110, 300]), thisWeekImports: ok }, now)).toEqual([]);
  });

  it("notes when several imports couldn't read every flyer", () => {
    const rows = [{ ok: true }, { ok: false }, { ok: false }, { ok: false }];
    expect(flippWarnings({ pause: null, weeks: usual, thisWeekImports: rows }, now)).toEqual([{ code: "errors", level: "watch", vars: { failed: 3 } }]);
  });
});

describe("the warning email", () => {
  it("goes to the alert address, else the feedback one", () => {
    expect(alertAddress({ FLIPP_ALERT_EMAIL_TO: "a@x.ca", FEEDBACK_EMAIL_TO: "b@x.ca" })).toBe("a@x.ca");
    expect(alertAddress({ FEEDBACK_EMAIL_TO: "b@x.ca" })).toBe("b@x.ca");
    expect(alertAddress({})).toBe("");
  });

  it("lists every warning in the owner's language, with a link to Admin", () => {
    const warnings = [
      { code: "refused", vars: { status: 403, until: "2026-12-24T12:00:00.000Z" } },
      { code: "spike", vars: { calls: 6000, usual: 2700 } },
    ];
    const en = alertEmail(warnings, "en", "https://app.example.com/");
    expect(en.subject).toBe("Flipp import: Flipp refused us");
    expect(en.html).toContain("Flipp refused the import (403)");
    expect(en.html).toContain("Thursday, December 24");
    expect(en.html).toContain("6,000 requests");
    expect(en.html).toContain('href="https://app.example.com/admin"');
    expect(alertEmail(warnings, "fr").subject).toBe("Importation Flipp : Flipp nous a refusés");
  });
});
