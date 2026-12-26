// Shows the app's alerts, and opens the recipe when one is tapped (client lib/alerts.js, server
// lib/alerts.js). It keeps no copy of the app: pages always come from the server, so a new version
// is never held back by this file.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const openPages = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data.json();
  } catch {
    // An alert has to show something whatever arrives, or phones stop delivering them.
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(alert.title || "The Matt Mo Cookbook", {
        body: alert.body || "",
        lang: alert.lang,
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag: alert.recipeId ? `recipe-${alert.recipeId}` : undefined,
        data: { url: alert.url || "/", recipeId: alert.recipeId || null },
      }),
      openPages().then((pages) => pages.forEach((page) => page.postMessage({ type: "friend-recipe" }))),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url = "/", recipeId = null } = event.notification.data || {};
  event.waitUntil(
    (async () => {
      // The app, already open (not a share link's page or Privacy): bring it forward and tell it.
      const page = (await openPages()).find((p) => /^\/(admin.*)?$/.test(new URL(p.url).pathname));
      if (!page) return self.clients.openWindow(url);
      page.postMessage({ type: "open-recipe", recipeId });
      return page.focus();
    })(),
  );
});
