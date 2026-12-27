import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_PNG_BYTES = 10 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function defaultFilename() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `toki-tiles-${y}${m}${d}-${hh}${mm}${ss}.png`;
}

export function sanitizePngFilename(filename) {
  // The UI may send either slash style, regardless of the server platform.
  const base = path.win32.basename(String(filename || '').trim()).replace(/[^A-Za-z0-9._-]/g, '');
  if (!base || base === '.' || base === '..') return defaultFilename();
  if (!base.toLowerCase().endsWith('.png')) return `${base}.png`;
  return base;
}

export function exportShareCardPng({ pngBase64, filename, downloadsDir } = {}) {
  if (typeof pngBase64 !== 'string' || !pngBase64.trim()) {
    throw new Error('Missing pngBase64 payload');
  }

  const stripped = pngBase64.replace(/^data:image\/png;base64,/i, '').trim();
  const buf = Buffer.from(stripped, 'base64');

  if (buf.length < 16 || buf.length > MAX_PNG_BYTES) {
    throw new Error(`Invalid PNG byte length: ${buf.length}`);
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error('Invalid PNG header');
  }

  const targetDir = path.resolve(downloadsDir || path.join(os.homedir(), 'Downloads'));
  fs.mkdirSync(targetDir, { recursive: true });

  const safeName = sanitizePngFilename(filename);
  const targetPath = path.resolve(targetDir, safeName);
  const dirPrefix = targetDir.endsWith(path.sep) ? targetDir : targetDir + path.sep;
  if (!targetPath.startsWith(dirPrefix)) {
    throw new Error('Resolved path escapes Downloads directory');
  }

  fs.writeFileSync(targetPath, buf);
  return { savedPath: targetPath, bytes: buf.length };
}
