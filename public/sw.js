const CACHE_NAME = "schoolflow-shell-v19";
const PRECACHE_URLS = [
  "/",
  "/portal.html",
  "/parent.html",
  "/apply.html",
  "/privacy.html",
  "/terms.html",
  "/manifest.webmanifest",
  "/icon.svg",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/apple-touch-icon.png",
  "/assets/schoolflow.css",
  "/assets/landing.css",
  "/assets/landing.js",
  "/assets/portal.js",
  "/assets/parent.js",
  "/assets/apply.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" }))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "SchoolFlow Attendance Alert",
    body: "A new attendance update has been posted for your child.",
    url: "/parent.html#attendance",
    tag: "schoolflow-attendance-alert",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          title: String(parsed.title || payload.title).slice(0, 120),
          body: String(parsed.body || payload.body).slice(0, 360),
          url: String(parsed.url || payload.url),
          tag: String(parsed.tag || payload.tag),
        };
      }
    } catch {
      const txt = event.data.text();
      if (txt) payload.body = String(txt).slice(0, 360);
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = String(event.notification?.data?.url || "/parent.html");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes("/parent.html") && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Never intercept cross-origin APIs (Supabase, Paystack, Google APIs) or server /api/* routes
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // CacheFirst for static icons/images
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // NetworkFirst with offline cache fallback for HTML, JS, CSS, and manifest
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === "navigate") {
            if (url.pathname.includes("parent")) return caches.match("/parent.html");
            if (url.pathname.includes("apply")) return caches.match("/apply.html");
            return caches.match("/portal.html");
          }
          return new Response("Offline", { status: 503, statusText: "Offline" });
        })
      )
  );
});
