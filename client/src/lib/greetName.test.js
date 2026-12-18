import { describe, expect, it } from "vitest";
import { greetName } from "./greetName.js";

describe("greetName", () => {
  it("uses the nickname when there is one", () => {
    expect(greetName({ name: "Alexandre Tremblay", nickname: "Alex" })).toBe("Alex");
  });
  it("otherwise uses the first word of the full name", () => {
    expect(greetName({ name: "  Marie-Ève   Gagnon " })).toBe("Marie-Ève");
    expect(greetName({ name: "Sam", nickname: "  " })).toBe("Sam");
  });
  it("is empty with neither, so Home asks", () => {
    expect(greetName({})).toBe("");
    expect(greetName({ name: null, nickname: null })).toBe("");
  });
});
