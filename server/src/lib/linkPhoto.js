import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isFetchableImageUrl, sniffImageType } from "./dealPhoto.js";

// Fetches the picture at a link the person pasted (the item pop-up's picture editor), so the app
// keeps its own copy. The link is the person's own text, so every hop is checked: only http(s),
// never a private or local address (the name is looked up first, and each redirect is checked
// again), at most 3 redirects, 15 seconds, 8 MB, and the bytes must be a picture.

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;
export const LINK_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export function isPrivateAddress(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff");
}

async function safeHost(url, resolve) {
  if (!isFetchableImageUrl(url)) return false;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await resolve(host, { all: true }).catch(() => []);
  return addresses.length > 0 && addresses.every((a) => !isPrivateAddress(a.address));
}

// { type, body } for the picture at `url`, or { code } when it can't be had.
export async function loadLinkPhoto(url, { fetchImpl = fetch, resolve = lookup } = {}) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!(await safeHost(current, resolve))) return { code: "notFetchable" };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetchImpl(current, {
        signal: controller.signal,
        redirect: "manual",
        headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", "User-Agent": "Mozilla/5.0 (compatible; MealPrep picture copy)" },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        if (!next) return { code: "status" };
        current = new URL(next, current).toString();
        continue;
      }
      if (!res.ok) return { code: "status" };
      const declared = Number(res.headers.get("content-length") || 0);
      if (declared > MAX_BYTES) return { code: "tooBig" };
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length === 0) return { code: "empty" };
      if (body.length > MAX_BYTES) return { code: "tooBig" };
      const type = sniffImageType(body);
      if (!LINK_PHOTO_TYPES.includes(type)) return { code: "notPhoto" };
      return { type, body };
    } catch {
      return { code: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }
  return { code: "tooManyRedirects" };
}
