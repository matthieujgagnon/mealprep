import { describe, expect, it } from "vitest";
import { binFixesOf, cleanBinFixes } from "./binFixes.js";

describe("What goes where: the account's corrections", () => {
  it("keeps a kind and one of the three bins", () => {
    expect(cleanBinFixes({ "food:meat": "garbage", "pack:eggCarton": "compost" })).toEqual({ "food:meat": "garbage", "pack:eggCarton": "compost" });
    expect(cleanBinFixes({})).toEqual({});
  });
  it("refuses anything else", () => {
    expect(cleanBinFixes({ "food:meat": "sink" })).toBeNull();
    expect(cleanBinFixes({ meat: "garbage" })).toBeNull();
    expect(cleanBinFixes({ "food:<b>": "garbage" })).toBeNull();
    expect(cleanBinFixes(["food:meat"])).toBeNull();
    expect(cleanBinFixes(null)).toBeNull();
    const many = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`food:k${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, "garbage"]));
    expect(Object.keys(many)).toHaveLength(41);
    expect(cleanBinFixes(many)).toBeNull();
  });
  it("gives the browser {} when there are none", () => {
    expect(binFixesOf({ binFixes: null })).toEqual({});
    expect(binFixesOf({ binFixes: { "food:meat": "garbage" } })).toEqual({ "food:meat": "garbage" });
  });
});
