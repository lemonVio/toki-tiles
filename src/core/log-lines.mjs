import fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

// Memory is bounded by the block plus the longest single record. Use the
// opening size so a busy client cannot keep this scan following new writes.
export function* logLines(file) {
  const fd = fs.openSync(file, 'r');
  try {
    let remaining = fs.fstatSync(fd).size;
    const chunk = Buffer.allocUnsafe(Math.min(remaining, 128 * 1024));
    const decoder = new StringDecoder('utf8');
    let tail = '', first = true;
    while (remaining > 0) {
      const bytes = fs.readSync(fd, chunk, 0, Math.min(remaining, chunk.length), null);
      if (!bytes) throw new Error('Log truncated during scan');
      remaining -= bytes;
      let text = decoder.write(chunk.subarray(0, bytes));
      if (first && text) {
        first = false;
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      }
      let start = 0, end;
      while ((end = text.indexOf('\n', start)) >= 0) {
        const line = tail + text.slice(start, end);
        yield line.endsWith('\r') ? line.slice(0, -1) : line;
        start = end + 1;
        tail = '';
      }
      tail += text.slice(start);
    }
    tail += decoder.end();
    if (tail) yield tail;
  } finally { fs.closeSync(fd); }
}
