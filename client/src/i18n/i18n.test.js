// Guards for the bilingual app: French and English always have the same
// texts, every text the code asks for exists, and no screen has English
// typed straight into it (it would show in French too).
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { en } from "./en.js";
import { fr } from "./fr.js";
import { SRC, hardCodedTexts, sourceFiles } from "./scan.js";
import { COPY_TOKEN, HELP_COPIES, copyKeys, helpLinesFor, helpTextFor } from "../lib/helpCopies.js";

const PLURAL_FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    const isPlural =
      v &&
      typeof v === "object" &&
      "other" in v &&
      Object.keys(v).every((k) => PLURAL_FORMS.has(k)) &&
      Object.values(v).every((x) => typeof x === "string");
    if (v && typeof v === "object" && !Array.isArray(v) && !isPlural) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

const vars = (s) => new Set([...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
const textsOf = (v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v : Object.values(v));

const FLAT_EN = flatten(en);
const FLAT_FR = flatten(fr);

describe("translations", () => {
  it("French and English have exactly the same keys", () => {
    expect(Object.keys(FLAT_FR).filter((k) => !(k in FLAT_EN))).toEqual([]);
    expect(Object.keys(FLAT_EN).filter((k) => !(k in FLAT_FR))).toEqual([]);
  });

  it("every text is filled in, and both languages use the same {placeholders}", () => {
    const problems = [];
    for (const [key, enVal] of Object.entries(FLAT_EN)) {
      const frVal = FLAT_FR[key];
      if (frVal == null) continue;
      if (typeof enVal !== typeof frVal || Array.isArray(enVal) !== Array.isArray(frVal)) {
        problems.push(`${key}: different shapes`);
        continue;
      }
      const enTexts = textsOf(enVal);
      const frTexts = textsOf(frVal);
      if (Array.isArray(enVal) && enVal.length !== frVal.length) problems.push(`${key}: lists differ in length`);
      for (const s of [...enTexts, ...frTexts]) if (typeof s !== "string" || s.trim() === "") problems.push(`${key}: empty text`);
      const enVars = new Set(enTexts.flatMap((s) => [...vars(s)]));
      const frVars = new Set(frTexts.flatMap((s) => [...vars(s)]));
      const diff = [...enVars].filter((v) => !frVars.has(v)).concat([...frVars].filter((v) => !enVars.has(v)));
      if (diff.length) problems.push(`${key}: placeholders differ (${diff.join(", ")})`);
      if (typeof enVal === "object" && !Array.isArray(enVal)) {
        if (!("other" in enVal) || !("other" in frVal) || !("one" in frVal)) problems.push(`${key}: plural needs one/other`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("French isn't just English left in place", () => {
    // Words written the same in both languages (and names, units, symbols).
    const SAME = new Set(
      ("note notes total minimum maximum portions portion info options option photo photos message service section " +
        "sections menu date instructions description pause stop ok max min h g kg lb ml oz l flipp gemini metro maxi " +
        "iga provigo super c adonis walmart costco statcan le rabais fr en points simple restaurant collation " +
        "minute minutes nature type format application ingrédients ingredients suggestions suggestion volume carton cartons auto tofu dessert desserts compact stats compost bacon tilapia orange parent halal allergies gluten").split(" ")
    );
    const same = Object.entries(FLAT_EN)
      .filter(([k]) => !k.startsWith("same."))
      .filter(([k, v]) => {
        const fr = FLAT_FR[k];
        if (JSON.stringify(v) !== JSON.stringify(fr)) return false;
        const words = textsOf(v).join(" ").replace(/\{\w+\}/g, " ").toLowerCase().match(/\p{L}+/gu) || [];
        return words.some((w) => !SAME.has(w));
      })
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
    expect(same).toEqual([]);
  });

  it("the Statistics Canada links open its page in the app's language", () => {
    // t() falls back to English when a French text is missing, so a link that
    // was never given a French address would quietly open the English page.
    const KEYS = ["help.sources.statcan.tableUrl", "help.sources.statcan.licenceUrl"];
    for (const key of KEYS) {
      const enUrl = new URL(FLAT_EN[key]);
      const frUrl = new URL(FLAT_FR[key]);
      expect(enUrl.hostname, key).toMatch(/(^|\.)statcan\.gc\.ca$/);
      expect(frUrl.hostname, key).toBe(enUrl.hostname);
      expect(frUrl.href, key).not.toBe(enUrl.href);
      expect(enUrl.pathname, key).toMatch(/\/en\//);
      expect(frUrl.pathname, key).toMatch(/\/fr\//);
    }
  });

  it("every key the code asks for exists", () => {
    const missing = [];
    for (const file of sourceFiles(SRC).filter((f) => !f.includes(`${path.sep}i18n${path.sep}`))) {
      const src = fs.readFileSync(file, "utf8");
      for (const m of src.matchAll(/\b(?:t|tx)\(\s*["'`]([\w.]+)["'`]/g)) {
        const key = m[1];
        if (!(key in FLAT_EN) && !(key in FLAT_FR)) missing.push(`${path.relative(SRC, file)}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("no English typed straight into a screen", () => {
  const files = sourceFiles(SRC).filter((f) => f.endsWith(".jsx"));
  it.each(files.map((f) => [path.relative(SRC, f), f]))("%s", (_, file) => {
    expect(hardCodedTexts(file)).toEqual([]);
  });
});

describe("Help button copies", () => {
  const tokenIds = (text) => [...String(text).matchAll(COPY_TOKEN)].map((m) => m[1]);
  const helpTexts = (flat) =>
    Object.entries(flat).filter(([k]) => /^help\.(sections\.\w+\.lines|faq\.\w+\.a)$/.test(k));

  it("every [[id]] in Help is a known copy, and both languages use the same ones in the same lines", () => {
    const problems = [];
    for (const [key, enLines] of helpTexts(FLAT_EN)) {
      const frLines = FLAT_FR[key];
      enLines.forEach((line, i) => {
        const enIds = tokenIds(line).sort();
        const frIds = tokenIds(frLines[i]).sort();
        if (enIds.join() !== frIds.join()) problems.push(`${key}[${i}]: en [${enIds}] vs fr [${frIds}]`);
        for (const id of [...enIds, ...frIds]) if (!HELP_COPIES[id]) problems.push(`${key}[${i}]: unknown copy ${id}`);
      });
    }
    expect(problems).toEqual([]);
  });

  it("every copy reads labels that exist in both languages, and every copy is used", () => {
    const problems = [];
    for (const [id, copy] of Object.entries(HELP_COPIES)) {
      for (const key of copyKeys(copy)) {
        if (typeof FLAT_EN[key] === "undefined" && !(`${key}.other` in FLAT_EN)) problems.push(`${id}: ${key} missing in en`);
        if (typeof FLAT_FR[key] === "undefined" && !(`${key}.other` in FLAT_FR)) problems.push(`${id}: ${key} missing in fr`);
      }
    }
    const used = new Set(helpTexts(FLAT_EN).flatMap(([, lines]) => lines.flatMap(tokenIds)));
    for (const id of Object.keys(HELP_COPIES)) if (!used.has(id)) problems.push(`${id}: not used in Help`);
    expect(problems).toEqual([]);
  });
});

describe("Help text for admins only (« Je l'ai comme… » is admin-only for now)", () => {
  const helpTexts = (flat) =>
    Object.entries(flat)
      .filter(([k]) => /^help\.(sections\.\w+\.lines|faq\.\w+\.a)$/.test(k))
      .flatMap(([key, lines]) => lines.map((line, i) => [`${key}[${i}]`, line]));
  const ADMIN_SPAN = /<admin>[\s\S]*?<\/admin>/g;
  const FEATURE_WORDS = /rcHaveAs|chipHaveAs|rowHaveAs|I have it as|Je l'ai comme|Also counts as|Compte aussi comme/i;

  it("every <admin> has its </admin>, in the same lines in both languages", () => {
    const problems = [];
    for (const [flat, other] of [[FLAT_EN, FLAT_FR], [FLAT_FR, FLAT_EN]]) {
      const otherTexts = Object.fromEntries(helpTexts(other));
      for (const [where, line] of helpTexts(flat)) {
        const bare = line.replace(ADMIN_SPAN, "");
        if (/<\/?admin>/.test(bare)) problems.push(`${where}: an <admin> without its </admin>`);
        const spans = (line.match(ADMIN_SPAN) || []).length;
        const otherSpans = (otherTexts[where].match(ADMIN_SPAN) || []).length;
        if (spans !== otherSpans) problems.push(`${where}: ${spans} admin-only parts here, ${otherSpans} in the other language`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("a tester's Help never names « Je l'ai comme… », its three buttons or Also counts as, in either language", () => {
    const problems = [];
    for (const flat of [FLAT_EN, FLAT_FR]) {
      for (const [where, line] of helpTexts(flat)) {
        const seen = helpTextFor(line, false);
        if (FEATURE_WORDS.test(seen) || /<\/?admin>/.test(seen)) problems.push(`${where}: ${seen.slice(0, 80)}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("an admin's Help has all of it back, with no marker showing", () => {
    for (const flat of [FLAT_EN, FLAT_FR]) {
      const all = helpTexts(flat).map(([, line]) => helpTextFor(line, true));
      expect(all.some((line) => /<\/?admin>/.test(line))).toBe(false);
      for (const word of ["rcHaveAs", "rowHaveAs"]) expect(all.some((line) => line.includes(`[[${word}]]`))).toBe(true);
    }
    expect(helpTextFor(FLAT_EN["help.sections.inventory.lines"].find((l) => l.includes("Also counts as")), true)).toMatch(/^Open an item and/);
    expect(helpTextFor(FLAT_FR["help.sections.inventory.lines"].find((l) => l.includes("Compte aussi comme")), true)).toMatch(/^Ouvrez un article et/);
  });

  it("a line that was only admin text is left out for a tester, and the others keep their order", () => {
    expect(helpLinesFor(["one.", "<admin>two.</admin>", "three.<admin> four.</admin>"], false)).toEqual(["one.", "three."]);
    expect(helpLinesFor(["one.", "<admin>two.</admin>", "three.<admin> four.</admin>"], true)).toEqual(["one.", "two.", "three. four."]);
    expect(helpLinesFor(["no markers"], false)).toEqual(["no markers"]);
  });
});
