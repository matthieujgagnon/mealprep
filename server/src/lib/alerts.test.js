import { describe, expect, it } from "vitest";
import { alertTime, cleanDevice, friendRecipeAlert, isPushAddress } from "./alerts.js";

const p256dh = Buffer.alloc(65, 4).toString("base64url");
const auth = Buffer.alloc(16, 7).toString("base64url");
const endpoint = "https://web.push.apple.com/QOx123";

describe("alerts", () => {
  it("only calls the browsers' own push services", () => {
    for (const ok of [endpoint, "https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-bl2p.notify.windows.com/w/?token=x"]) expect(isPushAddress(ok), ok).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://user@fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilpush.apple.com.example/x",
      "https://127.0.0.1/x",
      "https://localhost/x",
      "not an address",
      null,
    ]) expect(isPushAddress(bad), String(bad)).toBe(false);
  });

  it("takes a device only with its two keys, at their real sizes", () => {
    expect(cleanDevice({ endpoint, keys: { p256dh, auth }, extra: 1 })).toEqual({ endpoint, p256dh, auth });
    expect(cleanDevice({ endpoint, keys: { p256dh } })).toBe(null);
    expect(cleanDevice({ endpoint, keys: { p256dh: "abc", auth } })).toBe(null);
    expect(cleanDevice({ endpoint: "https://example.com", keys: { p256dh, auth } })).toBe(null);
    expect(cleanDevice(undefined)).toBe(null);
  });

  it("is written in the language of the person who gets it, French unless they chose English", () => {
    const recipe = { id: "r1", title: "Lemon chicken orzo", prepTimeMinutes: 10, cookTimeMinutes: 25 };
    expect(friendRecipeAlert({ recipe, senderName: "Marie", locale: "en" })).toEqual({ title: "Marie sent you a recipe", body: "Lemon chicken orzo · 35 min", recipeId: "r1", url: "/?recipe=r1", lang: "en" });
    expect(friendRecipeAlert({ recipe, senderName: "Marie", locale: null }).title).toBe("Marie vous a envoyé une recette");
    expect(friendRecipeAlert({ recipe: { id: "r2", title: "Soupe" }, senderName: null, locale: "fr" })).toMatchObject({ title: "Un ami vous a envoyé une recette", body: "Soupe" });
  });

  it("says a time the short way", () => {
    expect([0, null, 35, 60, 65, 140].map(alertTime)).toEqual([null, null, "35 min", "1 h", "1 h 05", "2 h 20"]);
  });
});
