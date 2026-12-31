// 離線時能打開 App，以及收推播
const CACHE = "shell-v1";
const SAME = { ignoreVary: true }; // 只看網址。預先下載和頁面自己載入的標頭不同，但內容一樣
self.addEventListener("install", (event) => {
  self.skipWaiting();
  // 第一次打開就先存好，之後沒網路也打得開
  event.waitUntil(fetch("./", { cache: "no-cache" }).then(async (res) => { if (res.ok) await keep(await caches.open(CACHE), res); }).catch(() => {}));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(event));
  else event.respondWith(asset(request));
});

// 頁面先問網路，才能拿到新版；失敗或太慢時用上次的
async function page(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match("./");
  try {
    const fresh = await fetch("./", { cache: "no-cache", signal: saved ? AbortSignal.timeout(4000) : undefined });
    if (!fresh.ok) throw new Error(String(fresh.status));
    await fresh.clone().text(); // 確定整頁都拿到了
    event.waitUntil(keep(cache, fresh.clone()).catch(() => {}));
    return fresh;
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

// 新版的檔案全部下載好，才換掉舊版。中途斷線的話，下次還能用完整的舊版
async function keep(cache, page) {
  const html = await page.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], location.href).href);
  await Promise.all(files.map(async (file) => {
    if (await cache.match(file, SAME)) return;
    const res = await fetch(file);
    if (!res.ok) throw new Error(String(res.status));
    await cache.put(file, res);
  }));
  await cache.put("./", page);
  for (const old of await cache.keys()) if (old.url.includes("/assets/") && !files.includes(old.url)) await cache.delete(old);
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request, SAME);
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
