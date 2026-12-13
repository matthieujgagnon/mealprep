import { describe, expect, it } from "vitest";
import { isPrivateAddress, loadLinkPhoto } from "./linkPhoto.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const publicDns = async () => [{ address: "93.184.216.34" }];
const answer = (status, body = Buffer.alloc(0), headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  arrayBuffer: async () => body,
});

describe("copying a picture from a pasted link", () => {
  it("returns the picture when the link gives one", async () => {
    const photo = await loadLinkPhoto("https://shop.example/a.png", { resolve: publicDns, fetchImpl: async () => answer(200, PNG) });
    expect(photo.type).toBe("image/png");
  });

  it("refuses a page that isn't a picture", async () => {
    const photo = await loadLinkPhoto("https://shop.example/p", { resolve: publicDns, fetchImpl: async () => answer(200, Buffer.from("<html>")) });
    expect(photo.code).toBe("notPhoto");
  });

  it("never reaches a private address, by name or through a redirect", async () => {
    let calls = 0;
    const fetchImpl = async () => (calls++, answer(302, undefined, { location: "http://169.254.169.254/latest" }));
    expect((await loadLinkPhoto("https://shop.example/a.png", { resolve: publicDns, fetchImpl })).code).toBe("notFetchable");
    expect(calls).toBe(1);
    const sneaky = async () => [{ address: "10.0.0.5" }];
    expect((await loadLinkPhoto("https://inside.example/a.png", { resolve: sneaky, fetchImpl: async () => answer(200, PNG) })).code).toBe("notFetchable");
  });

  it("knows the private ranges", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["93.184.216.34", "2606:4700::1111"]) expect(isPrivateAddress(ip)).toBe(false);
  });
});
