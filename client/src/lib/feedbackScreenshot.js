// "Add a screenshot" in the Feedback form (components/Feedback.jsx): a picture of the
// screen behind the form, made only when the person presses it and shown to them before
// they send. The Feedback form itself, the toast and anything marked
// `data-no-screenshot` are left out. It is a JPEG of at most SCREENSHOT_MAX_SIDE px on
// its longer side, made smaller until it fits SCREENSHOT_MAX_BYTES (the server checks
// the same limit: server/src/lib/feedback.js cleanScreenshot). A picture from another
// site that can't be read (a recipe's photo) shows as a grey box.
// html-to-image is loaded only when the button is pressed.

export const SCREENSHOT_MAX_SIDE = 1280;
export const SCREENSHOT_MAX_BYTES = 600_000;
const QUALITIES = [0.72, 0.55, 0.4];
const TIMEOUT_MS = 15_000;
// A 1×1 light grey pixel, for a picture that can't be read.
const PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAIAAAOnk2AAAACwAAAAAAQABAAACAkQBADs=";

const LEFT_OUT = ["riso-feedback-layer", "riso-toast"];
export function keepInScreenshot(node) {
  if (!node || node.nodeType !== 1) return true;
  if (node.hasAttribute?.("data-no-screenshot")) return false;
  return !LEFT_OUT.some((name) => node.classList?.contains(name));
}

// How big the picture is: the window, made smaller to fit SCREENSHOT_MAX_SIDE.
export function screenshotSize(width, height) {
  const scale = Math.min(1, SCREENSHOT_MAX_SIDE / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

// The bytes a data URL holds (base64: 3 bytes for every 4 characters).
export const dataUrlBytes = (url) => Math.floor((String(url).split(",")[1] || "").length * 0.75);

// Resolves with a "data:image/jpeg;base64,…" of what is on screen now, or throws.
export async function takeScreenshot(doc = document, win = window) {
  const { toCanvas } = await import("html-to-image");
  const width = win.innerWidth;
  const height = win.innerHeight;
  const size = screenshotSize(width, height);
  const draw = (skipFonts) =>
    toCanvas(doc.body, {
      width,
      height,
      pixelRatio: size.scale,
      backgroundColor: "#f4f1ea",
      filter: keepInScreenshot,
      imagePlaceholder: PLACEHOLDER,
      cacheBust: false,
      skipFonts,
      // Only what is in the window: the page as it is scrolled.
      style: { transform: `translate(${-win.scrollX}px, ${-win.scrollY}px)`, transformOrigin: "0 0" },
    });
  const withTimeout = (promise) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("Screenshot took too long")), TIMEOUT_MS))]);
  let canvas;
  try {
    canvas = await withTimeout(draw(false));
  } catch {
    // The fonts couldn't be read: the same picture in the browser's own font.
    canvas = await withTimeout(draw(true));
  }
  for (const quality of QUALITIES) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.startsWith("data:image/jpeg") && dataUrlBytes(url) <= SCREENSHOT_MAX_BYTES) return url;
  }
  throw new Error("Screenshot too big");
}
