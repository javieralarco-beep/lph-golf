// LPH Golf: solo avisos (no guarda nada en caché)
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = {title:"LPH Golf", body: e.data ? e.data.text() : ""}; }
  e.waitUntil(self.registration.showNotification(d.title || "LPH Golf", {
    body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png",
    tag: "lph-" + Date.now(), requireInteraction: true,           // se queda en pantalla hasta que lo toques (donde el sistema lo permite)
    data: {url: d.url || "/#dias"}}));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/#dias", self.location.origin);
  e.waitUntil(self.clients.matchAll({type:"window", includeUncontrolled:true}).then(async cs => {
    for (const c of cs){ if (c.url.startsWith(self.location.origin)){ c.postMessage({goto: url.hash || "#dias"}); try { await c.focus(); } catch {} return; } }
    return self.clients.openWindow(url.href);
  }));
});
