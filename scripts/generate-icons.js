/**
 * Generates the DeskPulse PWA icons as PNGs using only Node built-ins.
 *
 * Draws a dark rounded-free (maskable) tile with an ECG "pulse" trace in the
 * accent colour, then encodes it as an RGBA PNG. Run with: node scripts/generate-icons.js
 */

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "apps", "web", "public", "icons");

// --- CRC32 -----------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // Raw scanlines with filter byte 0.
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- Drawing ---------------------------------------------------------------
const BG = { r: 13, g: 20, b: 36 }; // deep navy
const BG_TOP = { r: 17, g: 27, b: 48 };
const ACCENT = { r: 45, g: 212, b: 191 }; // teal
const ACCENT_HI = { r: 125, g: 245, b: 226 };

// ECG path in normalized coordinates (x, y) with y=0 at top.
const PATH = [
  [0.04, 0.56],
  [0.2, 0.56],
  [0.26, 0.49],
  [0.32, 0.56],
  [0.42, 0.56],
  [0.48, 0.22],
  [0.54, 0.8],
  [0.6, 0.56],
  [0.72, 0.56],
  [0.8, 0.44],
  [0.9, 0.56],
  [0.96, 0.56],
];

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const thickness = size * 0.052; // line half-thickness
  const glow = size * 0.11;
  const pts = PATH.map(([x, y]) => [x * size, y * size]);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Vertical gradient background.
      const t = y / size;
      let r = BG_TOP.r + (BG.r - BG_TOP.r) * t;
      let g = BG_TOP.g + (BG.g - BG_TOP.g) * t;
      let b = BG_TOP.b + (BG.b - BG_TOP.b) * t;

      // Distance to the ECG path.
      let minDist = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = distToSegment(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        if (d < minDist) minDist = d;
      }

      if (minDist < glow) {
        // Soft glow around the line.
        const glowAmt = Math.max(0, 1 - minDist / glow);
        const a = glowAmt * 0.35;
        r = r + (ACCENT.r - r) * a;
        g = g + (ACCENT.g - g) * a;
        b = b + (ACCENT.b - b) * a;
      }
      if (minDist < thickness) {
        // Solid line, brighter at the core.
        const core = Math.max(0, 1 - minDist / thickness);
        const lr = ACCENT.r + (ACCENT_HI.r - ACCENT.r) * core;
        const lg = ACCENT.g + (ACCENT_HI.g - ACCENT.g) * core;
        const lb = ACCENT.b + (ACCENT_HI.b - ACCENT.b) * core;
        r = lr;
        g = lg;
        b = lb;
      }

      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

mkdirSync(outDir, { recursive: true });
for (const size of [512, 192, 180]) {
  const png = encodePng(size, size, drawIcon(size));
  const name = size === 180 ? "apple-touch-icon.png" : `icon-${size}.png`;
  writeFileSync(join(outDir, name), png);
  console.log(`wrote ${name} (${png.length} bytes)`);
}