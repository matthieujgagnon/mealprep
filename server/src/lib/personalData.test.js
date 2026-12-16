import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GROUPS, RELATIONS, personalCounts, reportFileName, reportHtml } from "./personalData.js";
import { makeZip, readZip as unzip } from "./zip.js";
import { __messages } from "./i18n.js";

const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");

// Every list on the User model: `name Model[]` or `name Model?` lines.
function userLists() {
  const body = schema.match(/^model User \{([\s\S]*?)^\}/m)[1];
  const lists = [];
  for (const line of body.split("\n")) {
    const m = line.trim().match(/^(\w+)\s+(\w+)(\[\]|\?)/);
    if (m && /^[A-Z]/.test(m[2]) && m[2] !== "InviteCode" && m[2] !== "DateTime" && m[2] !== "Json" && m[2] !== "String" && m[2] !== "Int" && m[2] !== "Boolean") lists.push(m[1]);
  }
  return lists;
}

describe("Law 25 report", () => {
  it("covers every list the User model has, so nothing about a person is left out", () => {
    const lists = userLists();
    expect(lists.length).toBeGreaterThan(20);
    expect(Object.keys(RELATIONS).sort()).toEqual(lists.sort());
    for (const rel of Object.values(RELATIONS)) expect(GROUPS).toContain(rel.group);
  });

  it("names every list and group in French and English", () => {
    for (const lang of ["en", "fr"]) {
      const r = __messages[lang].report;
      for (const key of Object.keys(RELATIONS)) expect(r.table[key], `${lang} table.${key}`).toBeTruthy();
      for (const g of GROUPS) expect(r.group[g], `${lang} group.${g}`).toBeTruthy();
    }
  });

  it("writes a zip any unzip tool can read, with names in UTF-8", () => {
    const photo = Buffer.from([1, 2, 3, 4, 5]);
    const text = "Pâté chinois ".repeat(50);
    const files = unzip(makeZip([{ name: "report.html", data: text }, { name: "photos/é.jpg", data: photo }]));
    expect(files["report.html"].toString("utf8")).toBe(text);
    expect(files["photos/é.jpg"]).toEqual(photo);
  });

  const data = {
    account: { email: "sam@example.com", name: "Sam <b>", locale: "en", createdAt: new Date("2026-11-12"), shareUsage: false },
    lists: Object.fromEntries(Object.keys(RELATIONS).map((k) => [k, []])),
  };
  data.lists.recipes = [{ title: "Pâté chinois", ingredients: [] }];
  data.lists.plannerEntries = [{ weekStart: "2026-12-14", dayOfWeek: 2, mealType: "supper", recipe: { title: "Pâté chinois" } }];
  data.lists.feedback = [{ createdAt: new Date("2026-12-01"), message: "<script>x</script>" }];

  it("lists what they have in their language, escaping what they typed", () => {
    const html = reportHtml(data, new Date("2026-12-16T12:00:00Z"));
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("Everything the app keeps about sam@example.com");
    expect(html).toContain("Pâté chinois");
    expect(html).toContain("2026-12-16 · supper · Pâté chinois");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain("Sam &lt;b&gt;");
    expect(html).not.toContain("<script>");
    const fr = reportHtml({ ...data, account: { ...data.account, locale: null } });
    expect(fr).toContain('<html lang="fr">');
    expect(fr).toContain("Tout ce que l&#39;appli garde sur sam@example.com");
  });

  it("counts each list, and names the file without the email's domain", () => {
    expect(personalCounts(data)).toMatchObject({ recipes: 1, plannerEntries: 1, feedback: 1, sessions: 0 });
    expect(reportFileName("sam.t+x@example.com", new Date("2026-12-16T12:00:00Z"))).toBe("cookbook-sam-t-x-2026-12-16.zip");
  });
});

