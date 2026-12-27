import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

// F1 (顺势叠瓦) · 天青汝窑 (Song Celadon)
const PALETTE = {
  c1Top: '#1c525a',
  c1: '#143c42',
  c2: '#1f646b',
  c3: '#329191',
  c4: '#52c4b8',
  c5: '#c8fff2',
  rim: '#ebfffa',
  shadow: '#051518',
};

function hexRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function sdRoundRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const bx = w / 2 - r;
  const by = h / 2 - r;
  const dx = Math.abs(px - cx) - bx;
  const dy = Math.abs(py - cy) - by;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function compositeOver(rgba, idx, sr, sg, sb, sa) {
  if (sa <= 0) return;
  const da = rgba[idx + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  const dr = rgba[idx] / 255;
  const dg = rgba[idx + 1] / 255;
  const db = rgba[idx + 2] / 255;
  rgba[idx] = Math.round(clamp((sr * sa + dr * da * (1 - sa)) / oa, 0, 1) * 255);
  rgba[idx + 1] = Math.round(clamp((sg * sa + dg * da * (1 - sa)) / oa, 0, 1) * 255);
  rgba[idx + 2] = Math.round(clamp((sb * sa + db * da * (1 - sa)) / oa, 0, 1) * 255);
  rgba[idx + 3] = Math.round(clamp(oa, 0, 1) * 255);
}

function drawShadow(rgba, size, x, y, w, h, rx, dx, dy, blur, rgb, maxAlpha) {
  const sr = rgb[0] / 255;
  const sg = rgb[1] / 255;
  const sb = rgb[2] / 255;
  const sigma = Math.max(0.4, blur * 0.65);
  const inv2s2 = 1 / (2 * sigma * sigma);
  const pad = Math.ceil(blur * 2.4 + 2);
  const minX = Math.max(0, Math.floor(x + dx - pad));
  const maxX = Math.min(size - 1, Math.ceil(x + w + dx + pad));
  const minY = Math.max(0, Math.floor(y + dy - pad));
  const maxY = Math.min(size - 1, Math.ceil(y + h + dy + pad));

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const d = sdRoundRect(px + 0.5 - dx, py + 0.5 - dy, x, y, w, h, rx);
      let a = 0;
      if (d <= 0) {
        a = maxAlpha;
      } else if (d < blur * 2.4) {
        a = maxAlpha * Math.exp(-d * d * inv2s2);
      }
      if (a > 0.001) {
        compositeOver(rgba, (py * size + px) * 4, sr, sg, sb, a);
      }
    }
  }
}

function drawTile(rgba, size, x, y, w, h, rx, rgbStart, rgbEnd, rimRgb, rimWidth, rimAlpha) {
  const r1 = rgbStart[0] / 255;
  const g1 = rgbStart[1] / 255;
  const b1 = rgbStart[2] / 255;
  const r2 = rgbEnd[0] / 255;
  const g2 = rgbEnd[1] / 255;
  const b2 = rgbEnd[2] / 255;
  const rr = rimRgb[0] / 255;
  const rg = rimRgb[1] / 255;
  const rb = rimRgb[2] / 255;

  const minX = Math.max(0, Math.floor(x - 2));
  const maxX = Math.min(size - 1, Math.ceil(x + w + 2));
  const minY = Math.max(0, Math.floor(y - 2));
  const maxY = Math.min(size - 1, Math.ceil(y + h + 2));

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const cx = px + 0.5;
      const cy = py + 0.5;
      const d = sdRoundRect(cx, cy, x, y, w, h, rx);
      const cov = clamp(0.5 - d, 0, 1);
      if (cov <= 0) continue;

      const t = clamp(((cx - x) / w + (cy - y) / h) * 0.5, 0, 1);
      const fr = r1 + (r2 - r1) * t;
      const fg = g1 + (g2 - g1) * t;
      const fb = b1 + (b2 - b1) * t;
      const idx = (py * size + px) * 4;
      compositeOver(rgba, idx, fr, fg, fb, cov);

      if (rimAlpha > 0 && d > -rimWidth - 0.6 && d < 0.5) {
        const innerCov = Math.min(cov, clamp((d + rimWidth + 0.6) / Math.max(0.6, rimWidth * 0.8), 0, 1));
        if (innerCov > 0) {
          compositeOver(rgba, idx, rr, rg, rb, rimAlpha * innerCov);
        }
      }
    }
  }
}

const C1_TOP = hexRgb(PALETTE.c1Top);
const C1 = hexRgb(PALETTE.c1);
const C2 = hexRgb(PALETTE.c2);
const C4 = hexRgb(PALETTE.c4);
const C5 = hexRgb(PALETTE.c5);
const RIM = hexRgb(PALETTE.rim);
const SHADOW = hexRgb(PALETTE.shadow);

function renderRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  if (size >= 32) {
    const s = size / 64;
    drawTile(rgba, size, 6 * s, 32 * s, 24 * s, 24 * s, 6.5 * s, C1_TOP, C1, RIM, 0.72 * s, 0.26);
    drawShadow(rgba, size, 17.5 * s, 19 * s, 27 * s, 27 * s, 7.4 * s, -0.8 * s, 1.6 * s, 1.8 * s, SHADOW, 0.34);
    drawTile(rgba, size, 17.5 * s, 19 * s, 27 * s, 27 * s, 7.4 * s, C4, C2, RIM, 0.72 * s, 0.32);
    drawShadow(rgba, size, 29 * s, 6 * s, 29 * s, 29 * s, 8 * s, -1.1 * s, 2.2 * s, 2.1 * s, SHADOW, 0.38);
    drawTile(rgba, size, 29 * s, 6 * s, 29 * s, 29 * s, 8 * s, C5, C4, RIM, 0.78 * s, 0.58);
  } else {
    const s = size / 16;
    drawTile(rgba, size, 1 * s, 8 * s, 6.5 * s, 6.5 * s, 1.7 * s, C1_TOP, C1, RIM, 0.45 * s, 0.20);
    drawShadow(rgba, size, 4.4 * s, 4.5 * s, 6.8 * s, 6.8 * s, 1.8 * s, -0.25 * s, 0.45 * s, 0.55 * s, SHADOW, 0.26);
    drawTile(rgba, size, 4.4 * s, 4.5 * s, 6.8 * s, 6.8 * s, 1.8 * s, C4, C2, RIM, 0.45 * s, 0.24);
    drawShadow(rgba, size, 8 * s, 1 * s, 7 * s, 7 * s, 2 * s, -0.3 * s, 0.55 * s, 0.65 * s, SHADOW, 0.30);
    drawTile(rgba, size, 8 * s, 1 * s, 7 * s, 7 * s, 2 * s, C5, C4, RIM, 0.5 * s, 0.44);
  }
  return rgba;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tBuf, data])), 0);
  return Buffer.concat([len, tBuf, data, crcBuf]);
}

function encodePngRgba(size, rgba) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const rowBytes = size * 4;
  for (let y = 0; y < size; y++) {
    const srcOff = y * rowBytes;
    const dstOff = y * (1 + rowBytes);
    raw[dstOff] = 0;
    rgba.copy(raw, dstOff + 1, srcOff, srcOff + rowBytes);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeDibRgba(size, rgba) {
  const andRowBytes = Math.ceil(size / 32) * 4;
  const xorSize = size * size * 4;
  const andSize = andRowBytes * size;

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);              // biSize
  header.writeInt32LE(size, 4);             // biWidth
  header.writeInt32LE(size * 2, 8);         // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12);              // biPlanes
  header.writeUInt16LE(32, 14);             // biBitCount
  header.writeUInt32LE(0, 16);              // biCompression (BI_RGB)
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  const xorBuf = Buffer.alloc(xorSize);
  const andBuf = Buffer.alloc(andSize);

  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y; // bottom-up
    const xorRowOff = y * size * 4;
    const andRowOff = y * andRowBytes;
    for (let x = 0; x < size; x++) {
      const srcOff = (srcY * size + x) * 4;
      const r = rgba[srcOff];
      const g = rgba[srcOff + 1];
      const b = rgba[srcOff + 2];
      const a = rgba[srcOff + 3];
      const dstOff = xorRowOff + x * 4;
      xorBuf[dstOff] = b;
      xorBuf[dstOff + 1] = g;
      xorBuf[dstOff + 2] = r;
      xorBuf[dstOff + 3] = a;
      if (a === 0) {
        andBuf[andRowOff + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }

  return Buffer.concat([header, xorBuf, andBuf]);
}

function buildIco(sizes = [16, 24, 32, 48, 64, 256]) {
  const images = sizes.map((size) => {
    const rgba = renderRgba(size);
    return {
      size,
      data: size >= 128 ? encodePngRgba(size, rgba) : encodeDibRgba(size, rgba),
    };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const dirEntries = [];
  let offset = 6 + images.length * 16;
  for (const img of images) {
    const entry = Buffer.alloc(16);
    entry[0] = img.size >= 256 ? 0 : img.size;
    entry[1] = img.size >= 256 ? 0 : img.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(img.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += img.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...images.map((i) => i.data)]);
}

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128">
  <defs>
    <linearGradient id="toki-b" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${PALETTE.c1Top}"/>
      <stop offset="100%" stop-color="${PALETTE.c1}"/>
    </linearGradient>
    <linearGradient id="toki-m" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${PALETTE.c4}"/>
      <stop offset="100%" stop-color="${PALETTE.c2}"/>
    </linearGradient>
    <linearGradient id="toki-h" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${PALETTE.c5}"/>
      <stop offset="100%" stop-color="${PALETTE.c4}"/>
    </linearGradient>
    <filter id="toki-s1" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="-0.8" dy="1.6" stdDeviation="1.8" flood-color="${PALETTE.shadow}" flood-opacity="0.34"/>
    </filter>
    <filter id="toki-s2" x="-35%" y="-35%" width="170%" height="170%">
      <feDropShadow dx="-1.1" dy="2.2" stdDeviation="2.1" flood-color="${PALETTE.shadow}" flood-opacity="0.38"/>
    </filter>
  </defs>
  <rect x="6" y="32" width="24" height="24" rx="6.5" fill="url(#toki-b)"/>
  <rect x="6.35" y="32.35" width="23.3" height="23.3" rx="6.15" fill="none" stroke="${PALETTE.rim}" stroke-opacity="0.26" stroke-width="0.72"/>
  <g filter="url(#toki-s1)">
    <rect x="17.5" y="19" width="27" height="27" rx="7.4" fill="url(#toki-m)"/>
    <rect x="17.85" y="19.35" width="26.3" height="26.3" rx="7.05" fill="none" stroke="${PALETTE.rim}" stroke-opacity="0.32" stroke-width="0.72"/>
  </g>
  <g filter="url(#toki-s2)">
    <rect x="29" y="6" width="29" height="29" rx="8" fill="url(#toki-h)"/>
    <rect x="29.4" y="6.4" width="28.2" height="28.2" rx="7.6" fill="none" stroke="${PALETTE.rim}" stroke-opacity="0.58" stroke-width="0.78"/>
  </g>
</svg>
`;

const outPath = path.join(PROJECT_ROOT, 'assets', 'icon.ico');
const ico = buildIco([16, 20, 24, 28, 32, 36, 40, 48, 64, 128, 256]);
fs.writeFileSync(path.join(PROJECT_ROOT, 'assets', 'logo.svg'), logoSvg, 'utf8');
fs.writeFileSync(outPath, ico);

const previewsDir = path.join(PROJECT_ROOT, 'docs', 'previews');
fs.mkdirSync(previewsDir, { recursive: true });
fs.writeFileSync(path.join(previewsDir, 'icon128.png'), encodePngRgba(128, renderRgba(128)));
fs.writeFileSync(path.join(previewsDir, 'icon24.png'), encodePngRgba(24, renderRgba(24)));

console.log(`Built ${outPath} (${ico.length} bytes, magic=${ico.subarray(0, 4).toString('hex')}, count=${ico.readUInt16LE(4)})`);
