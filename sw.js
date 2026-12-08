// Service worker Dompet Patungan.
// - Tampilan aplikasi (HTML/CSS/JS/ikon) disimpan di cache, jadi tetap bisa dibuka saat offline.
// - Data (GET /api/debts) diambil dari server dulu; kalau offline, pakai salinan terakhir.
// - Tambah/ubah/hapus selalu butuh koneksi ke server.
// Naikkan VERSION setiap kali file aplikasi diubah supaya HP mengambil versi baru.

const VERSION = "v5";
const SHELL_CACHE = `dompet-shell-${VERSION}`;
const DATA_CACHE = "dompet-data";

const SHELL_FILES = [
  "/",
  "/style.css",
  "/app.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/favicon-32.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("dompet-shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // Data: network dulu, cadangan dari cache saat offline.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then(
            (hit) =>
              hit ||
              new Response(JSON.stringify({ error: "Sedang offline" }), {
                status: 503,
                headers: { "Content-Type": "application/json" },
              })
          )
        )
    );
    return;
  }

  // Halaman & aset: ambil dari cache langsung, perbarui di belakang layar.
  const key = req.mode === "navigate" ? "/" : req;
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const hit = await cache.match(key);
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});
