import { describe, expect, it } from "vitest";
import { deviceState, isIPhone, isNewFromFriend } from "./alerts.js";

const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.1 Safari/605.1.15";

const device = ({ userAgent, permission = "default", installed = false, push = true, ...nav }) => ({
  navigator: { userAgent, ...(push && { serviceWorker: {} }), ...nav },
  matchMedia: () => ({ matches: installed }),
  ...(push && { PushManager: class {}, Notification: { permission } }),
});

describe("isNewFromFriend", () => {
  const sent = { sharedAt: "2026-12-22T00:00:00Z", sharedSeen: false, inCookbook: false, inImported: false, onShelf: false };
  it("is a friend's recipe waiting in From friends, not opened yet", () => {
    expect(isNewFromFriend(sent)).toBe(true);
    expect(isNewFromFriend({ ...sent, sharedSeen: true })).toBe(false);
    expect(isNewFromFriend({ ...sent, inCookbook: true })).toBe(false);
    expect(isNewFromFriend({ ...sent, inImported: true })).toBe(false);
    expect(isNewFromFriend({ ...sent, onShelf: true })).toBe(false);
    expect(isNewFromFriend({ id: "mine" })).toBe(false);
  });
});

describe("deviceState", () => {
  it("an iPhone has to put the app on the Home Screen first", () => {
    expect(deviceState(device({ userAgent: IPHONE, push: false }))).toBe("install");
    expect(deviceState(device({ userAgent: IPHONE, installed: true }))).toBe("ready");
    expect(deviceState(device({ userAgent: IPHONE, installed: true, push: false }))).toBe("unsupported"); // before iOS 16.4
  });
  it("other phones and computers can be asked right in the browser", () => {
    expect(deviceState(device({ userAgent: ANDROID }))).toBe("ready");
    expect(deviceState(device({ userAgent: ANDROID, permission: "denied" }))).toBe("blocked");
    expect(deviceState(device({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 0 }))).toBe("ready");
  });
  it("knows an iPad that says it is a Mac", () => {
    expect(isIPhone({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isIPhone({ userAgent: MAC, platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });
});
