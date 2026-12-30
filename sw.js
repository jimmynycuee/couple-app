// 離線時能打開 App，以及收推播
const CACHE = "shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") event.respondWith(page());
  else event.respondWith(asset(request));
});

// 頁面先問網路，才能拿到新版；失敗或太慢時用上次的
async function page() {
  const cache = await caches.open(CACHE);
  const saved = await cache.match("./");
  try {
    const fresh = await fetch("./", { cache: "no-cache", signal: saved ? AbortSignal.timeout(4000) : undefined });
    if (!fresh.ok) throw new Error(String(fresh.status));
    await cache.put("./", fresh.clone());
    const html = await fresh.clone().text();
    for (const old of await cache.keys()) {
      const file = new URL(old.url).pathname.split("/").pop();
      if (old.url.includes("/assets/") && !html.includes(file)) await cache.delete(old); // 清掉舊版檔案
    }
    return fresh;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved && request.url.includes("/assets/")) return saved; // 檔名含雜湊值，內容不會變
  try {
    const fresh = await fetch(request);
    if (fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data.json(); } catch { /* 內容不完整時仍要顯示通知，否則 iOS 可能取消訂閱 */ }
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || "有新的消息", { body: data.body || "", icon: "icon-192.png", data: { url: data.url } }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => list.forEach((c) => c.postMessage({ type: "refresh" }))),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url;
  const hash = typeof url === "string" && url.startsWith("#/") ? url : "#/today";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (list) => {
    if (!list.length) return self.clients.openWindow(`./${hash}`);
    list[0].postMessage({ type: "open", hash });
    return list[0].focus();
  }));
});
