// Alerts on this device (server lib/alerts.js sends them; public/sw.js shows them). A device gets
// alerts once its person says yes here: the browser gives it an address, and the server keeps it.
// This file is the only one that talks to the browser about it. The Android and iPhone store apps
// will answer the same questions their own way: `alertStatus`, `turnOnAlerts`, `turnOffAlerts`.
import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";

const OWNER_KEY = "alerts-owner"; // the account this device's alerts are for
const ASK_CLOSED_KEY = "alerts-ask-closed"; // "Not now" on the From friends card

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private browsing: nothing is remembered
  }
};

// A recipe a friend sent that has not been opened yet: Recipes' dot and the card's "New". It has to
// be waiting in From friends (a copy moved to the Cookbook or taken from a shelf has been seen).
export function isNewFromFriend(recipe) {
  return recipe.sharedSeen === false && Boolean(recipe.sharedAt) && !recipe.inCookbook && !recipe.inImported && !recipe.onShelf;
}

// ---- This device --------------------------------------------------------------------------

export function isIPhone(nav = navigator) {
  // An iPad says it is a Mac; a Mac has no touch screen.
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
}

export function isInstalled(win = window) {
  return Boolean(win.navigator.standalone || win.matchMedia?.("(display-mode: standalone)").matches);
}

// What this device can do before anyone is asked:
//   "install"      an iPhone, in the browser: alerts work only from the app on the Home Screen
//   "unsupported"  the browser has no alerts
//   "blocked"      the person said no; only the device's settings can change that
//   "ready"        it can be asked, or already said yes
export function deviceState(win = window) {
  if (isIPhone(win.navigator) && !isInstalled(win)) return "install";
  if (!win.navigator.serviceWorker || !win.PushManager || !win.Notification) return "unsupported";
  if (win.Notification.permission === "denied") return "blocked";
  return "ready";
}

async function subscription() {
  const worker = await navigator.serviceWorker?.getRegistration();
  return (await worker?.pushManager?.getSubscription()) ?? null;
}

// "on" | "off" | "install" | "unsupported" | "blocked", for this account on this device.
export async function alertStatus(userId) {
  const state = deviceState();
  if (state !== "ready") return state;
  return Notification.permission === "granted" && read(OWNER_KEY) === userId && (await subscription()) ? "on" : "off";
}

const keyBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Asks the phone, then tells the server. Call it straight from a tap: phones refuse to ask otherwise.
// Returns the new status ("off" when the person closed the phone's question); throws if it failed.
export async function turnOnAlerts(userId) {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
  await navigator.serviceWorker.register("/sw.js");
  const worker = await navigator.serviceWorker.ready;
  const { publicKey } = await api.alertKey();
  await (await worker.pushManager.getSubscription())?.unsubscribe();
  const sub = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api.addAlertDevice(sub.toJSON());
  write(OWNER_KEY, userId);
  return "on";
}

// Off on this device, and forgotten by the server. Also on logout: nothing about one account may
// show on a device it has left.
export async function turnOffAlerts() {
  write(OWNER_KEY, null);
  const sub = await subscription();
  if (!sub) return "off";
  await Promise.allSettled([api.removeAlertDevice(sub.endpoint), sub.unsubscribe()]);
  return "off";
}

// Once per opening: the browser may have changed this device's address since, so the server gets it
// again. Alerts left on by another account (its session ended without a logout) are turned off.
export async function syncAlerts(userId) {
  if (deviceState() !== "ready") return;
  const sub = await subscription();
  if (!sub) return;
  if (read(OWNER_KEY) === userId) await api.addAlertDevice(sub.toJSON());
  else await turnOffAlerts();
}

// { status, busy, turnOn, turnOff } for a page. `status` is null until it is known; it is read again
// when the person comes back from the phone's settings.
export function useAlerts(userId) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const look = () => alertStatus(userId).then((s) => live && setStatus(s), () => live && setStatus("unsupported"));
    const onShow = () => document.visibilityState === "visible" && look();
    look();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [userId]);
  const change = useCallback(async (step) => {
    setBusy(true);
    try {
      const next = await step();
      setStatus(next);
      return next;
    } finally {
      setBusy(false);
    }
  }, []);
  const turnOn = useCallback(() => change(() => turnOnAlerts(userId)), [change, userId]);
  const turnOff = useCallback(() => change(turnOffAlerts), [change]);
  return { status, busy, turnOn, turnOff };
}

export const askClosed = () => read(ASK_CLOSED_KEY) === "1";
export const closeAsk = () => write(ASK_CLOSED_KEY, "1");

// ---- A tap on an alert --------------------------------------------------------------------
// The app opens at /?recipe=<id>, or, already open, public/sw.js sends it { type: "open-recipe" }.
// The recipe waits here until someone is signed in and the app is drawn.

let waiting = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("recipe");
let listener = null;

export const waitingRecipe = () => waiting;

// The app has opened it: the address goes back to normal, so a reload does not open it again.
export function recipeOpened() {
  waiting = null;
  if (new URLSearchParams(window.location.search).has("recipe")) window.history.replaceState(null, "", window.location.pathname);
}

// `on.open(id)`: an alert was tapped; `on.arrived()`: one came in while the app is open.
export function listenToAlerts(on) {
  listener = on;
  return () => {
    listener = null;
  };
}

if (typeof navigator !== "undefined") {
  navigator.serviceWorker?.addEventListener?.("message", ({ data }) => {
    if (data?.type === "friend-recipe") listener?.arrived();
    if (data?.type !== "open-recipe" || !data.recipeId) return;
    if (listener) listener.open(data.recipeId);
    else waiting = data.recipeId;
  });
}
