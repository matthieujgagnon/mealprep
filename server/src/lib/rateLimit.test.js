import { describe, expect, it } from "vitest";
import { clientIp, makeLimiter } from "./rateLimit.js";

describe("the limit on tries", () => {
  it("allows max tries in the window, then refuses until the window has passed", () => {
    const limit = makeLimiter({ max: 2, windowMs: 1000 });
    expect(limit.take("a", 0)).toBe(true);
    expect(limit.take("a", 10)).toBe(true);
    expect(limit.take("a", 20)).toBe(false);
    expect(limit.take("b", 20)).toBe(true);
    expect(limit.take("a", 1011)).toBe(true);
  });

  it("starts over for a key after reset (a right password)", () => {
    const limit = makeLimiter({ max: 1, windowMs: 1000 });
    limit.take("a", 0);
    expect(limit.take("a", 1)).toBe(false);
    limit.reset("a");
    expect(limit.take("a", 2)).toBe(true);
  });

  it("uses the address Express worked out (it trusts Render's one proxy)", () => {
    expect(clientIp({ headers: { "x-forwarded-for": "1.2.3.4" }, ip: "5.6.7.8" })).toBe("5.6.7.8");
    expect(clientIp({ socket: { remoteAddress: "9.9.9.9" } })).toBe("9.9.9.9");
  });
});
