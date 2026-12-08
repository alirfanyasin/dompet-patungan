// Server kecil tanpa dependensi: menyajikan aplikasi + API CRUD yang menyimpan ke data.json.
// Jalankan: node server.js   (lalu buka http://localhost:5173)

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const PORT = Number(process.env.PORT) || 5173;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, "data.json");

// Hanya file ini yang disajikan ke browser.
const STATIC_FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "application/javascript; charset=utf-8"],
  // PWA
  "/sw.js": ["sw.js", "application/javascript; charset=utf-8"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json; charset=utf-8"],
  "/icons/icon-192.png": ["icons/icon-192.png", "image/png"],
  "/icons/icon-512.png": ["icons/icon-512.png", "image/png"],
  "/icons/icon-maskable-512.png": ["icons/icon-maskable-512.png", "image/png"],
  "/icons/apple-touch-icon.png": ["icons/apple-touch-icon.png", "image/png"],
  "/icons/favicon-32.png": ["icons/favicon-32.png", "image/png"],
  // iOS kadang meminta ikon di root.
  "/apple-touch-icon.png": ["icons/apple-touch-icon.png", "image/png"],
  "/favicon.ico": ["icons/favicon-32.png", "image/png"],
};

// ---------- Penyimpanan data.json ----------
function readData() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function writeData(list) {
  // Tulis ke file sementara lalu rename, supaya data.json tidak rusak kalau proses terhenti.
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, DATA_FILE);
}

// ---------- Validasi ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const cleanName = (s) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, 30);

// Bersihkan input. partial=true untuk PUT (hanya field yang dikirim).
function sanitize(input, partial) {
  const out = {};
  const errors = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

  if (!partial || has("debtor")) {
    out.debtor = cleanName(input.debtor);
    if (!out.debtor) errors.push("debtor wajib diisi");
  }
  if (!partial || has("creditor")) {
    out.creditor = cleanName(input.creditor);
    if (!out.creditor) errors.push("creditor wajib diisi");
  }
  if (!partial || has("amount")) {
    out.amount = Math.round(Number(input.amount));
    if (!Number.isFinite(out.amount) || out.amount <= 0) errors.push("amount harus angka > 0");
  }
  if (!partial || has("note")) {
    out.note = String(input.note ?? "").trim().slice(0, 60);
  }
  if (!partial || has("date")) {
    out.date = String(input.date ?? "");
    if (!DATE_RE.test(out.date)) errors.push("date harus format YYYY-MM-DD");
  }
  if (!partial || has("paidAt")) {
    out.paidAt = input.paidAt ? String(input.paidAt) : null;
    if (out.paidAt && !DATE_RE.test(out.paidAt)) errors.push("paidAt harus format YYYY-MM-DD atau null");
    out.paidStamp = out.paidAt ? Number(input.paidStamp) || Date.now() : undefined;
  }
  return { value: out, errors };
}

function sameName(a, b) {
  return cleanName(a).toLowerCase() === cleanName(b).toLowerCase();
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- HTTP helpers ----------
function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    return res.end();
  }
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error("Body terlalu besar"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("JSON tidak valid"));
      }
    });
    req.on("error", reject);
  });
}

// ---------- API ----------
// GET    /api/debts        -> semua catatan
// GET    /api/debts/:id    -> satu catatan
// POST   /api/debts        -> buat catatan baru (boleh kirim id lama, dipakai untuk "Batalkan" hapus)
// PUT    /api/debts/:id    -> ubah sebagian field (mis. { paidAt: "2026-12-08" } atau { paidAt: null })
// DELETE /api/debts/:id    -> hapus catatan (ditolak 403 kalau sudah lunas)
async function handleApi(req, res, id) {
  const list = readData();
  const idx = id ? list.findIndex((d) => d.id === id) : -1;

  if (req.method === "GET") {
    if (!id) return send(res, 200, list);
    return idx === -1 ? send(res, 404, { error: "Catatan tidak ditemukan" }) : send(res, 200, list[idx]);
  }

  if (req.method === "POST" && !id) {
    const body = await readBody(req);
    const { value, errors } = sanitize(body, false);
    if (!errors.length && sameName(value.debtor, value.creditor)) errors.push("debtor dan creditor tidak boleh sama");
    if (errors.length) return send(res, 400, { error: errors.join(", ") });

    const newId = typeof body.id === "string" && /^[a-z0-9]{6,20}$/.test(body.id) && !list.some((d) => d.id === body.id) ? body.id : uid();
    const item = {
      id: newId,
      ...value,
      createdAt: Number(body.createdAt) || Date.now(),
    };
    if (item.paidStamp === undefined) delete item.paidStamp;
    list.push(item);
    writeData(list);
    return send(res, 201, item);
  }

  if (req.method === "PUT" && id) {
    if (idx === -1) return send(res, 404, { error: "Catatan tidak ditemukan" });
    const body = await readBody(req);
    const { value, errors } = sanitize(body, true);
    const merged = { ...list[idx], ...value };
    if (!errors.length && sameName(merged.debtor, merged.creditor)) errors.push("debtor dan creditor tidak boleh sama");
    if (errors.length) return send(res, 400, { error: errors.join(", ") });
    if (merged.paidStamp === undefined) delete merged.paidStamp;
    list[idx] = merged;
    writeData(list);
    return send(res, 200, merged);
  }

  if (req.method === "DELETE" && id) {
    if (idx === -1) return send(res, 404, { error: "Catatan tidak ditemukan" });
    if (list[idx].paidAt) return send(res, 403, { error: "Catatan yang sudah lunas tidak boleh dihapus" });
    list.splice(idx, 1);
    writeData(list);
    return send(res, 204);
  }

  return send(res, 405, { error: "Metode tidak didukung" });
}

// ---------- Server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    const m = url.pathname.match(/^\/api\/debts(?:\/([^/]+))?\/?$/);
    if (m) return await handleApi(req, res, m[1] ? decodeURIComponent(m[1]) : null);

    const file = STATIC_FILES[url.pathname];
    if (file && req.method === "GET") {
      const [name, type] = file;
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
      return fs.createReadStream(path.join(ROOT, name)).pipe(res);
    }
    send(res, 404, { error: "Tidak ditemukan" });
  } catch (err) {
    console.error(err);
    send(res, 400, { error: err.message || "Terjadi kesalahan" });
  }
});

server.listen(PORT, () => {
  console.log(`Dompet Patungan jalan di http://localhost:${PORT}`);
  // Alamat untuk dibuka dari HP di Wi-Fi yang sama.
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === "IPv4" && !a.internal) console.log(`Dari HP (Wi-Fi sama): http://${a.address}:${PORT}`);
    }
  }
  console.log(`Data disimpan di ${DATA_FILE}`);
});
