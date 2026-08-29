const GOVERNOR_CACHE_PREFIX = "governor-";
const STATIC_CACHE = "governor-static-v1";
const RUNTIME_CACHE = "governor-runtime-v1";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/offline.html",
  "/icons/apple-touch-icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];
const RUNTIME_DESTINATIONS = new Set(["script", "style", "font", "image"]);
const DEFAULT_NOTIFICATION_ICON = "/icons/icon-192.png";
const MAX_PUSH_ROUTE_LENGTH = 512;
const MAX_PUSH_ICON_LENGTH = 256;

function isGovernorCache(name) {
  return name.startsWith(GOVERNOR_CACHE_PREFIX);
}

async function deleteGovernorCaches() {
  const names = await caches.keys();
  await Promise.all(names.filter(isGovernorCache).map((name) => caches.delete(name)));
}

async function deleteOldGovernorCaches() {
  const currentCaches = new Set([STATIC_CACHE, RUNTIME_CACHE]);
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => isGovernorCache(name) && !currentCaches.has(name))
      .map((name) => caches.delete(name)),
  );
}

function isRuntimeCacheableRequest(request, url) {
  if (request.method !== "GET") {
    return false;
  }

  return (
    url.origin === self.location.origin &&
    url.pathname.startsWith("/_next/static/") &&
    RUNTIME_DESTINATIONS.has(request.destination)
  );
}

function responseCanBeCached(response) {
  const cacheControl = response.headers.get("cache-control")?.toLowerCase() ?? "";
  return response.ok && !cacheControl.includes("no-store") && !cacheControl.includes("private");
}

function boundedString(value, maximum) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function sameOriginRoute(candidate, maximumLength) {
  if (
    typeof candidate !== "string" ||
    candidate.length > maximumLength ||
    !candidate.startsWith("/")
  ) {
    return null;
  }

  const url = new URL(candidate, self.location.origin);
  return url.origin !== self.location.origin ? null : `${url.pathname}${url.search}${url.hash}`;
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(deleteOldGovernorCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }

  if (!isRuntimeCacheableRequest(request, url)) {
    return;
  }

  event.respondWith(
    caches.match(request).then(async (cached) => {
      if (cached) {
        return cached;
      }

      const response = await fetch(request);
      if (responseCanBeCached(response)) {
        const cache = await caches.open(RUNTIME_CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    }),
  );
});

self.addEventListener("message", (event) => {
  if (
    event.origin !== self.location.origin ||
    event.data?.type !== "GOVERNOR_PURGE_CACHES"
  ) {
    return;
  }
  event.waitUntil(deleteGovernorCaches());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() ?? {};
  } catch {
    payload = {};
  }

  const title = boundedString(payload.title, 80) || "Governor";
  const body = boundedString(payload.body, 180);
  const route = sameOriginRoute(payload.url, MAX_PUSH_ROUTE_LENGTH) ?? "/";
  const icon = sameOriginRoute(payload.icon, MAX_PUSH_ICON_LENGTH) ?? DEFAULT_NOTIFICATION_ICON;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      data: { route },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = sameOriginRoute(event.notification.data?.route, MAX_PUSH_ROUTE_LENGTH) ?? "/";
  const target = new URL(route, self.location.origin);

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const existingClient = clients.find((client) => new URL(client.url).origin === self.location.origin);
      if (existingClient) {
        await existingClient.navigate(target.href);
        return existingClient.focus();
      }
      return self.clients.openWindow(target.pathname + target.search + target.hash);
    }),
  );
});
