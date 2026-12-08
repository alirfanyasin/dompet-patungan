// Membuat ikon PWA (PNG) tanpa library: latar gradasi pink + gambar dompet putih.
// Jalankan ulang kalau ingin mengubah ikon:  node scripts/make-icons.js

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const OUT = path.join(__dirname, "..", "icons");
fs.mkdirSync(OUT, { recursive: true });

// ---------- PNG encoder ----------
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- Bentuk (koordinat 0..1) ----------
// Jarak bertanda ke kotak bersudut bulat: < 0 berarti di dalam.
function roundRect(x, y, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  const dx = Math.max(Math.abs(x - cx) - hx, 0);
  const dy = Math.max(Math.abs(y - cy) - hy, 0);
  return Math.hypot(dx, dy) - r;
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

const C_A = hex("#e8337f");
const C_B = hex("#f472b6");
const C_PEACH = hex("#ffc48c");
const WHITE = [255, 255, 255];
const C_FLAP = hex("#ffd6e7");
const C_CLASP = hex("#e8337f");

// Warna satu titik (tanpa anti-alias); null = transparan.
function shade(x, y, rounded) {
  if (rounded && roundRect(x, y, 0, 0, 1, 1, 0.22) > 0) return null;

  // Latar: gradasi diagonal + cahaya peach di kanan atas.
  let c = mix(C_A, C_B, (x + y) / 2);
  const glow = Math.max(0, 1 - Math.hypot(x - 0.85, y - 0.1) / 0.55);
  c = mix(c, C_PEACH, glow * 0.45);

  // Dompet (dalam zona aman maskable 80%).
  if (roundRect(x, y, 0.2, 0.25, 0.72, 0.5, 0.06) < 0) c = C_FLAP; // lembaran belakang
  if (roundRect(x, y, 0.2, 0.34, 0.8, 0.76, 0.08) < 0) c = WHITE; // badan dompet
  if (roundRect(x, y, 0.56, 0.47, 0.84, 0.63, 0.06) < 0) c = C_CLASP; // pengait
  if (Math.hypot(x - 0.64, y - 0.55) < 0.032) c = WHITE; // kancing
  return c;
}

function render(size, rounded) {
  const SS = 4; // supersampling untuk tepi halus
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = shade((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, rounded);
          if (!c) continue;
          r += c[0]; g += c[1]; b += c[2]; a += 1;
        }
      }
      const i = (py * size + px) * 4;
      if (a) {
        buf[i] = Math.round(r / a);
        buf[i + 1] = Math.round(g / a);
        buf[i + 2] = Math.round(b / a);
      }
      buf[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return encodePNG(size, buf);
}

const targets = [
  ["icon-192.png", 192, true],
  ["icon-512.png", 512, true],
  ["icon-maskable-512.png", 512, false], // Android memotong sendiri bentuknya
  ["apple-touch-icon.png", 180, false], // iOS membulatkan sudut sendiri
  ["favicon-32.png", 32, true],
];
for (const [name, size, rounded] of targets) {
  fs.writeFileSync(path.join(OUT, name), render(size, rounded));
  console.log("dibuat", path.join("icons", name));
}
