// A small in-memory limit on tries, for signup and login now that anyone can
// sign up: at most `max` tries per key in `windowMs`. Kept in memory (a restart
// clears it), which is enough to stop a script guessing passwords or making
// accounts in a loop. AUTH_RATE_LIMIT=off switches it off (the browser tests,
// which sign up hundreds of accounts from one address); the unit tests run
// without it too, unless they set AUTH_RATE_LIMIT=on.

export function makeLimiter({ max, windowMs }) {
  const hits = new Map(); // key -> [times]
  return {
    // true if this try is allowed (and counts it), false if over the limit.
    take(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > 10_000) for (const [k, times] of hits) if (times.every((at) => now - at >= windowMs)) hits.delete(k);
      return true;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

export function limitsOn() {
  const setting = String(process.env.AUTH_RATE_LIMIT ?? (process.env.VITEST ? "off" : "on")).toLowerCase();
  return setting !== "off";
}

// The address a request came from. index.js trusts Render's one proxy
// ("trust proxy" 1), so req.ip is the visitor's address and can't be faked by
// a made-up X-Forwarded-For. Only kept in memory, never stored.
export function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || "unknown";
}
