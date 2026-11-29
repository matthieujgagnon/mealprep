// Usage events from the browser: the few things that never reach the server
// (a screen opened, a recipe card opened, the language switched, Cook mode and
// Store mode). Everything else, the server records itself (server/src/lib/usage.js).
//
// One rule for every call: track() never slows or breaks a page. Nothing is
// sent unless the person said yes to sharing their usage (setUsageSharing,
// from the account's shareUsage); events wait in a small queue and go in one
// batch every few seconds, or when the page is hidden; a failed send is
// dropped quietly and never shows anything on screen. Never pass text a person
// typed: `detail` is a screen name the server knows (anything else is stored as
// null) and `props` only keeps numbers and yes/no.

const SEND_EVERY_MS = 5000;
const MAX_QUEUE = 50;
let sharing = false;
let queue = [];
let timer = null;

export function setUsageSharing(on) {
  sharing = Boolean(on);
  if (!sharing) {
    queue = [];
    clearTimeout(timer);
    timer = null;
  }
}

export function isSharingUsage() {
  return sharing;
}

export function track(name, detail = null, props = null) {
  if (!sharing) return;
  try {
    queue.push({ name, detail, props, at: Date.now() });
    if (queue.length >= MAX_QUEUE) flushUsage();
    else if (!timer) timer = setTimeout(flushUsage, SEND_EVERY_MS);
  } catch {
    // never let counting get in the way
  }
}

export function flushUsage() {
  clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue.splice(0, MAX_QUEUE) });
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (typeof navigator !== "undefined" && navigator.sendBeacon?.("/api/usage", blob)) return;
  } catch {
    // fall through to fetch
  }
  try {
    fetch("/api/usage", { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" }, body }).catch(() => {});
  } catch {
    // dropped
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushUsage();
  });
}

// For the tests.
export function pendingUsage() {
  return queue.slice();
}
