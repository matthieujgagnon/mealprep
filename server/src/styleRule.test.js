import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The app's look comes from the values at the top of client/src/index.css (the `--riso-…` ones:
// colours, shadows, button heights, corners). See "Look" in docs/components.md. These tests fail
// when a change types a colour, a text size or a shadow by hand instead of using them, so the look
// stays one look. They read the CSS as text.
//
// What was already typed by hand before the rule is counted below, and those counts may only go
// DOWN: when you clean some up, lower the number here in the same change. Never raise one: use a
// value from the top of index.css, or add one there if the design system gets a new one.
const MOST_HAND_TYPED_COLOURS = 210;
const MOST_HAND_TYPED_SHADOWS = 76;
// The eight sizes of the design system, then the ones still to clean up (take one out once nothing
// uses it any more).
const TEXT_SIZES = [
  11, 12, 14, 16, 20, 26, 40, 64,
  8.5, 9, 9.5, 10, 10.5, 11.5, 12.5, 13, 13.5, 14.5, 15, 15.5, 17, 18, 19, 21, 22, 23, 24, 28, 30, 32, 34, 36, 38, 42, 44, 46, 48, 52, 56, 60, 72, 84, 92, 96,
];

const css = readFileSync(fileURLToPath(new URL("../../client/src/index.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
// The rules without the values themselves (`--name: …;`), which are the one place to type them.
const rules = css.replace(/(^|[{;])\s*--[\w-]+:[^;}]*;/g, "$1").replace(/(^|[{;\s])--[\w-]+:[^;}]*;/g, "$1");

function blocks() {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
}

// Every button that is a screen's main button. A new one joins an existing class where it can.
const isBlue = (body) => /background(-color)?:\s*(var\(--riso-(accent|blue)\)|#2323ff)\s*(;|$)/i.test(body);
const isButton = (selector) => /(btn|button|-next|-go)\b[^,]*\.(primary|main|inventory)\b|\.(cm-next|kid-go)\b/.test(selector) && !/:(hover|active|focus|disabled)/.test(selector);

describe("the app's look comes from the shared values", () => {
  it("no new colour typed by hand", () => {
    const typed = rules.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(typed.length, "a colour typed by hand in index.css: use a --riso-… colour").toBeLessThanOrEqual(MOST_HAND_TYPED_COLOURS);
  });

  it("no new text size", () => {
    const used = [...rules.matchAll(/font(?:-size)?:[^;{}]*?(?<![\w.-])(\d*\.?\d+)px/g)].map(([, size]) => Number(size));
    const added = [...new Set(used)].filter((size) => !TEXT_SIZES.includes(size));
    const gone = TEXT_SIZES.filter((size) => !used.includes(size));
    expect(added, "a text size the app doesn't have: use 11, 12, 14, 16, 20, 26, 40 or 64").toEqual([]);
    expect(gone, "nothing uses this text size any more: take it out of TEXT_SIZES").toEqual([]);
  });

  it("no new hard shadow typed by hand", () => {
    const typed = rules.match(/box-shadow:\s*-?[\d.]+px\s+-?[\d.]+px\s+0\s+[^;]*/g) ?? [];
    expect(typed.length, "a hard shadow typed by hand in index.css: use a --riso-shadow-… value").toBeLessThanOrEqual(MOST_HAND_TYPED_SHADOWS);
  });

  it("a blue main button has the main button's shadow", () => {
    const wrong = blocks()
      .filter(({ selector, body }) => isButton(selector) && isBlue(body) && /box-shadow:(?!\s*none)/.test(body))
      .filter(({ body }) => !/box-shadow:\s*var\(--riso-shadow-button\)/.test(body))
      .map(({ selector }) => selector);
    expect(wrong, "use var(--riso-shadow-button): --riso-shadow turns blue in Cook mode").toEqual([]);
  });

  it("the main button's shadow is the ink, and its three heights are 32, 40 and 48", () => {
    const value = (name) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
    expect(value("--riso-shadow-button")).toBe("3px 3px 0 var(--riso-ink)");
    expect([value("--riso-button-small"), value("--riso-button"), value("--riso-button-large")]).toEqual(["32px", "40px", "48px"]);
  });
});
