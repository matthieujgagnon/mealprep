import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCREENSHOT_MAX_BYTES, dataUrlBytes, keepInScreenshot, screenshotSize } from "./feedbackScreenshot.js";

describe("the screenshot", () => {
  it("has the server's limit", () => {
    const server = readFileSync(new URL("../../../server/src/lib/feedback.js", import.meta.url), "utf8");
    expect(server).toContain(`export const SCREENSHOT_MAX_BYTES = ${SCREENSHOT_MAX_BYTES.toLocaleString("en").replace(/,/g, "_")};`);
  });
  it("is the window's size, made smaller to fit 1280 px", () => {
    expect(screenshotSize(390, 844)).toEqual({ width: 390, height: 844, scale: 1 });
    expect(screenshotSize(2560, 1440)).toEqual({ width: 1280, height: 720, scale: 0.5 });
  });
  it("leaves out the form, the toast and anything marked", () => {
    const node = (classes, attrs = {}) => ({ nodeType: 1, classList: { contains: (c) => classes.includes(c) }, hasAttribute: (a) => a in attrs });
    expect(keepInScreenshot(node(["riso-feedback-layer"]))).toBe(false);
    expect(keepInScreenshot(node(["riso-theme", "riso-toast"]))).toBe(false);
    expect(keepInScreenshot(node([], { "data-no-screenshot": "" }))).toBe(false);
    expect(keepInScreenshot(node(["riso-popup"]))).toBe(true);
    expect(keepInScreenshot({ nodeType: 3 })).toBe(true);
  });
  it("counts a data URL's bytes", () => {
    expect(dataUrlBytes(`data:image/jpeg;base64,${Buffer.alloc(300).toString("base64")}`)).toBe(300);
  });
});
