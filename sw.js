const CACHE = "away-golf-v15-97-18";
const FILES = [
  "./",
  "./index.html",
  "./awarded-results.js",
  "./draw-print.js",
  "./cloud-request.js?v=15.97.18",
  "./styles.css?v=15.97.18",
  "./supabase.js?v=15.97.18",
  "./cloud.js?v=15.97.18",
  "./data.js?v=15.97.18",
  "./course-library.js?v=15.97.18",
  "./course-categories.js?v=15.97.18",
  "./course-locations.js?v=15.97.18",
  "./catalogue-review.js?v=15.97.18",
  "./safe-cloud.js?v=15.97.18",
  "./course-layout.js?v=15.97.18",
  "./app.js?v=15.97.18",
  "./shared-positions.js?v=15.97.18",
  "./player-substitution.js?v=15.97.18",
  "./spreadsheet-import.js?v=15.97.18",
  "./organiser-guide.js?v=15.97.18",
  "./organiser-guide.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./away-golf-mascot-mini.png",
  "./away-golf-woman-mascot.png",
  "./assets/away-golf-mascot-finish.png",
];
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (file) => {
      const response = await fetch(file, {cache: "reload"});
      if (!response.ok) throw new Error("Release download failed: " + file);
      // Cached HTML must be usable by navigations whose redirect mode is manual.
      const saved = response.redirected
        ? new Response(response.body, {status: response.status, headers: response.headers})
        : response;
      await cache.put(file, saved);
    }));
  })());
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_UPDATE") self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    Promise.all([
      caches
        .keys()
        .then((k) =>
          Promise.all(
            k.filter((x) => x.startsWith("away-golf-") && x !== CACHE).map((x) => caches.delete(x)),
          ),
        ),
    ]),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Release discovery must reach the network even while an older offline
  // release controls the page. This metadata is never a cached app asset.
  if (url.pathname.endsWith("/build-info.json")) {
    event.respondWith(fetch(event.request, {cache: "no-store"}));
    return;
  }
  if(url.pathname.endsWith("/development-tests.js"))return; // Explicit testing tools are never part of an event release.
  event.respondWith((async () => {
    const release=await caches.open(CACHE);
    const htmlAlias = event.request.mode === "navigate" && !url.pathname.endsWith("/") && !url.pathname.split("/").at(-1).includes(".")
      ? url.origin + url.pathname + ".html" : null;
    const saved = await release.match(event.request)
      || await release.match(url.href, {ignoreSearch:true})
      || (htmlAlias && await release.match(htmlAlias));
    if(saved)return saved;
    // Never mix a new network script with this release's cached page.
    if(event.request.mode==='navigate' || /\.(?:js|mjs|css|html|json|webmanifest|png|svg|ico)$/.test(url.pathname))
      return new Response("This release file is unavailable. Close the app and reopen it online to complete the update.",{status:503,headers:{"Content-Type":"text/plain"}});
    return fetch(event.request);
  })());
});
